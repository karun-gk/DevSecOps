# Fieldnotes architecture

This guide describes the checked-in Fieldnotes application and its two deployment
paths: local Docker Compose and the optional AWS/EKS deployment. It also maps the
delivery/security workflows and every tracked project file to its responsibility.

> **Scope:** This is a portfolio/demo architecture, not a fully provisioned
> production platform. In particular, the AWS Terraform configuration does not
> create PostgreSQL or an ingress controller. The AWS database is an external
> managed PostgreSQL service configured by the operator. Kubernetes exposes the
> web service as `ClusterIP`; the documented access method is `kubectl
> port-forward`.

## 1. Application and request flow

```mermaid
flowchart LR
    Browser["User browser"]

    subgraph Local["Local development: docker compose"]
        LocalWeb["web container<br/>unprivileged Nginx :8080"]
        LocalApi["api container<br/>Node.js 22 + Express :3000"]
        LocalDb[("db container<br/>PostgreSQL 16")]
        Volume[("postgres-data volume")]
        LocalWeb -->|"GET /api/*<br/>proxy to api:3000"| LocalApi
        LocalApi -->|"DATABASE_URL<br/>db:5432/portfolio"| LocalDb
        LocalDb --- Volume
    end

    subgraph AWS["Optional AWS runtime: EKS"]
        WebSvc["web ClusterIP Service :8080"]
        WebPods["2 web pods<br/>Nginx static site + reverse proxy"]
        ApiSvc["api ClusterIP Service :3000"]
        ApiPods["2 API pods<br/>Node.js 22 + Express"]
        K8sSecret[("Kubernetes Secret<br/>portfolio-runtime")]
        DbSecret["AWS Secrets Manager<br/>DATABASE_URL secret"]
        ManagedDb[("External managed PostgreSQL<br/>TLS required; not provisioned here")]
        WebSvc --> WebPods
        WebPods -->|"GET /api/*<br/>proxy to api:3000"| ApiSvc
        ApiSvc --> ApiPods
        K8sSecret -->|"DATABASE_URL"| ApiPods
        ApiPods -->|"PostgreSQL connection<br/>PGSSLMODE=require"| ManagedDb
        DbSecret -. "deployment job reads and syncs value" .-> K8sSecret
    end

    Browser -->|"Local: http://localhost:8080"| LocalWeb
    Browser -. "AWS: authorized kubectl port-forward<br/>or separately installed ingress" .-> WebSvc

    Static["Frontend files<br/>index.html, styles.css, app.js"]
    Routes["Express routes<br/>/healthz · /readyz · /api/posts"]
    Schema["PostgreSQL schema and seed rows<br/>backend/db/init.sql"]
    Static -. "served by Nginx" .-> LocalWeb
    Static -. "served by Nginx" .-> WebPods
    LocalApi --> Routes
    ApiPods --> Routes
    Schema -. "Compose initialization" .-> LocalDb
    Schema -. "operator initializes managed DB" .-> ManagedDb
```

### Request behavior

1. Nginx serves the static page and JavaScript. The browser requests
   `/api/posts` from the same origin; Nginx forwards `/api/*` to the API service.
2. Express responds to `/healthz` without a database query, checks the database
   with `SELECT 1` for `/readyz`, and reads the ordered post list for
   `/api/posts`. It returns JSON and generic client-facing errors.
3. The API uses a `pg` connection pool. In Kubernetes, `DATABASE_URL` comes from
   the `portfolio-runtime` Secret and `PGSSLMODE=require`; PostgreSQL itself is
   external to the Terraform-managed AWS resources.
4. The frontend creates post cards using DOM text nodes. If fetching fails, it
   displays an unavailable message rather than exposing API/database details.

## 2. AWS and Kubernetes topology

```mermaid
flowchart LR
    Operator["Trusted operator<br/>CIDR allow-listed"]
    Runner["GitHub Actions deploy job<br/>self-hosted Linux runner<br/>fieldnotes-vpc"]
    GitHub["GitHub repository<br/>manual deploy on main"]

    subgraph AWS["AWS account and configured region"]
        OIDC["GitHub OIDC provider<br/>short-lived role credentials"]
        DeployRole["GitHub deploy IAM role<br/>ECR push · EKS describe<br/>Secrets Manager read"]
        ECRapi[("Private ECR<br/>fieldnotes-api<br/>immutable tags · scan on push")]
        ECRweb[("Private ECR<br/>fieldnotes-web<br/>immutable tags · scan on push")]
        SecretManager[("AWS Secrets Manager<br/>DATABASE_SECRET_ARN")]
        subgraph VPC["VPC: 10.40.0.0/16 · 3 AZs"]
            Public["Public subnets<br/>one NAT gateway"]
            Private["Private subnets<br/>EKS managed node group<br/>1–2 Spot t3.medium nodes"]
            EKS["EKS control plane<br/>private + public API endpoint<br/>public CIDRs: trusted operators + NAT IPs"]
            subgraph Namespace["Kubernetes namespace: fieldnotes"]
                Web["web Deployment: 2 pods<br/>non-root Nginx :8080"]
                WebSvc["web Service: ClusterIP"]
                Api["api Deployment: 2 pods<br/>non-root Express :3000"]
                ApiSvc["api Service: ClusterIP"]
                KSecret[("portfolio-runtime Secret")]
                Policy["NetworkPolicy<br/>default deny ingress<br/>ingress-nginx → web<br/>web → API"]
                Kustomize["Kustomize<br/>k8s/kustomization.yaml"]
                WebSvc --> Web
                Web -->|"same-origin /api/*"| ApiSvc
                ApiSvc --> Api
                KSecret --> Api
                Kustomize -. "applies Deployments, Services, policies" .-> Web
                Kustomize -.-> Api
                Policy -. "restricts pod ingress" .-> Web
                Policy -.-> Api
            end
        end
        Postgres[("External managed PostgreSQL<br/>operator provisions, initializes,<br/>TLS-enables, and network-restricts")]
        OIDC --> DeployRole
        ECRapi -->|"image pulled by cluster"| Api
        ECRweb -->|"image pulled by cluster"| Web
        SecretManager -. "deployment reads secret" .-> Runner
        Api -->|"TLS PostgreSQL connection"| Postgres
        Private -->|"outbound via NAT"| Public
        Private --- EKS
    end

    GitHub -->|"OIDC token"| OIDC
    Runner -->|"build, scan, push images"| ECRapi
    Runner -->|"build, scan, push images"| ECRweb
    Runner -->|"aws eks update-kubeconfig<br/>kubectl apply -k + rollout status"| EKS
    Runner -->|"create/update Kubernetes Secret"| KSecret
    Operator -->|"kubectl / restricted API access"| EKS
    Operator -. "kubectl port-forward svc/web 8080:8080" .-> WebSvc
    Ingress["Optional external prerequisite:<br/>ingress-nginx controller"]
    Ingress -. "allowed by policy, but not installed<br/>or configured in this repository" .-> Web
```

The VPC, EKS cluster, ECR repositories, deploy role, and namespace-scoped EKS
access are managed in `infra/terraform/`. The `k8s/` manifests define only the
application namespace/workloads/services/network policies. The API service and
web service are both internal `ClusterIP` services; no public load balancer or
Ingress resource is defined in this repository.

The API and web pods are configured with non-root users, RuntimeDefault seccomp,
read-only root filesystems, dropped Linux capabilities, resource requests and
limits, and health probes. Kubernetes policy allows ingress from an
`ingress-nginx` namespace to web and from web to API, while default-denying pod
ingress. EKS VPC CNI network-policy support is enabled by Terraform.

## 3. Build, security, and release flows

```mermaid
flowchart LR
    Change["Pull request or push to main"]
    Repo["Source repository"]

    subgraph CI["portfolio-ci.yml: build and test"]
        Node["Node.js 22<br/>npm ci · tests · syntax checks · npm audit"]
        KubeCheck["kubectl kustomize k8s"]
        TfCheck["Terraform fmt + validate<br/>bootstrap and application IaC"]
        DockerBuild["Docker builds<br/>API + web"]
        ImageScan["Trivy image scans<br/>CRITICAL/HIGH"]
        Compose["Docker Compose smoke runtime"]
        Zap["OWASP ZAP baseline DAST<br/>web + /api/posts"]
        Reports["Upload ZAP reports"]
        Node --> KubeCheck --> TfCheck --> DockerBuild --> ImageScan --> Compose --> Zap --> Reports
    end

    subgraph Security["portfolio-security.yml: scheduled and change-triggered"]
        CodeQL["CodeQL<br/>JavaScript/TypeScript"]
        TrivyConfig["Trivy config scans<br/>Terraform + Kubernetes"]
        DepReview["Dependency Review<br/>pull requests"]
        Gitleaks["Gitleaks secret scan"]
    end

    subgraph InfraApproval["terraform-review.yml: infra changes"]
        PlanRole["GitHub OIDC → Terraform plan role"]
        Plan["terraform init + plan<br/>S3 state + DynamoDB lock"]
        Review["Plan summary and downloadable diff<br/>never apply a PR plan"]
        Artifact["Saved exact tfplan<br/>main push"]
        Approval["Protected production environment<br/>reviewer approval"]
        ApplyRole["GitHub OIDC → Terraform apply role"]
        Apply["terraform apply saved plan"]
        PlanRole --> Plan --> Review
        Review -->|"main push"| Artifact --> Approval --> ApplyRole --> Apply
    end

    subgraph Deploy["portfolio-deploy.yml: manual application release"]
        DeployGate["workflow_dispatch<br/>main only · production environment"]
        DeployRunner["Self-hosted Linux runner<br/>inside VPC"]
        AppTests["API tests + checks + npm audit"]
        Build["Build API and web images<br/>tag with Git commit SHA"]
        Scan["Trivy scans"]
        Push["Push immutable images to ECR"]
        SecretSync["Read Secrets Manager DATABASE_URL<br/>apply portfolio-runtime Secret"]
        Manifests["Set image tags<br/>kubectl apply -k k8s"]
        Rollout["Wait for API and web rollouts"]
        DeployGate --> DeployRunner --> AppTests --> Build --> Scan --> Push --> SecretSync --> Manifests --> Rollout
    end

    Change --> Repo
    Repo --> CI
    Repo --> Security
    Repo --> InfraApproval
    Repo --> Deploy
    Apply -. "provisions/updates infrastructure" .-> Infra["AWS VPC · EKS · ECR · IAM"]
    Push --> ECR["AWS ECR"]
    Manifests --> EKS["AWS EKS"]
    ECR --> EKS
```

### Bootstrap and infrastructure state

`infra/bootstrap/` is run manually by an operator before the Terraform review
workflow can use remote state. It creates a private, versioned, encrypted S3
state bucket, a DynamoDB lock table, the GitHub OIDC provider, and separate plan
and apply roles. The apply role receives an operator-supplied, reviewed
least-privilege policy. Bootstrap state starts locally and must be stored and
backed up securely.

The application Terraform uses the S3 backend with DynamoDB locking. Pull
requests produce a readable plan report but never apply it. A push to `main`
creates a saved plan; application of that exact plan waits for the protected
`production` environment and uses a separate OIDC apply role. Plan artifacts can
contain sensitive values, so repository access and artifact retention matter.

## 4. Repository file inventory

All tracked files at the time this guide was written are listed below. The
architecture guide itself is the new file `docs/architecture.md`.

| Area | Files | Responsibility |
|---|---|---|
| Project guidance | `README.md`, `SECURITY.md`, `LICENSE` | Project setup/architecture and operations; private vulnerability reporting and demo-service limitations; license. |
| Local configuration | `.env.example`, `.gitignore`, `.pre-commit-config.yaml`, `docker-compose.yml` | Local-only database password template; exclude secrets/build/Terraform state; Gitleaks pre-commit hook; three-service local stack and persistent PostgreSQL volume. |
| GitHub automation | `.github/dependabot.yml`, `.github/workflows/portfolio-ci.yml`, `.github/workflows/portfolio-security.yml`, `.github/workflows/portfolio-deploy.yml`, `.github/workflows/terraform-review.yml` | Weekly dependency/action updates; test/build/DAST; CodeQL, config/dependency/secret scanning; manual EKS release; Terraform plan and approval-gated apply. |
| API container and dependencies | `backend/Dockerfile`, `backend/.dockerignore`, `backend/package.json`, `backend/package-lock.json` | Multi-stage non-root Node 22 image; Docker build exclusions; Express/Helmet/pg scripts and pinned dependency graph. |
| API implementation | `backend/src/server.js`, `backend/src/app.js`, `backend/src/db.js` | HTTP startup and graceful shutdown; routes/security headers/errors; PostgreSQL pool and TLS configuration. |
| Database and API tests | `backend/db/init.sql`, `backend/test/app.test.js` | `posts` table and idempotent demo seed records; route, headers, and database-failure tests. |
| Frontend container and UI | `frontend/Dockerfile`, `frontend/.dockerignore`, `frontend/nginx.conf`, `frontend/index.html`, `frontend/app.js`, `frontend/styles.css` | Unprivileged Nginx image; build exclusions; static serving, security headers, API reverse proxy, health endpoint; page shell; post fetching/rendering; responsive styling. |
| Terraform bootstrap | `infra/bootstrap/main.tf`, `infra/bootstrap/variables.tf`, `infra/bootstrap/outputs.tf`, `infra/bootstrap/versions.tf`, `infra/bootstrap/terraform.tfvars.example`, `infra/bootstrap/.terraform.lock.hcl`, `infra/bootstrap/.gitignore` | State bucket/lock table/OIDC/roles; typed inputs; exported resource names/ARNs; Terraform/AWS provider constraints; example values; provider lock; exclude local state and variables. |
| AWS application infrastructure | `infra/terraform/main.tf`, `infra/terraform/variables.tf`, `infra/terraform/outputs.tf`, `infra/terraform/versions.tf`, `infra/terraform/terraform.tfvars.example`, `infra/terraform/.terraform.lock.hcl`, `infra/terraform/.gitignore` | VPC/EKS/ECR/deploy role/access; validated deployment inputs; cluster/repository outputs; S3 backend and provider; example values; provider lock; exclude local state and variables. |
| Kubernetes | `k8s/namespace.yaml`, `k8s/kustomization.yaml`, `k8s/web-deployment.yaml`, `k8s/web-service.yaml`, `k8s/api-deployment.yaml`, `k8s/api-service.yaml`, `k8s/network-policy.yaml` | Restricted namespace; manifest bundle; hardened two-replica web/API workloads; internal services; default-deny and app ingress allow rules. |

## 5. Tools and external services

| Tool/service | Where it is used |
|---|---|
| GitHub and GitHub Actions | Source, pull requests, CI/security workflows, artifacts, protected `production` environment, and workload identity. |
| Dependabot | Weekly updates for npm, Docker, Terraform, and GitHub Actions. |
| Node.js 22 and npm | API runtime, frontend JavaScript syntax check, dependency install/audit, unit tests. Express 5, Helmet 8, and `pg` are API libraries. |
| Docker and Docker Compose | Build both container images and run the local web/API/PostgreSQL stack for CI and development. |
| PostgreSQL 16 (Alpine image locally) | Local Compose database; production uses an operator-provided managed PostgreSQL service. |
| Nginx unprivileged image | Serves the static frontend and reverse-proxies API requests. |
| Terraform and AWS provider | Bootstrap IAM/state resources and provision the AWS application infrastructure. The configuration consumes the Terraform AWS VPC and EKS modules. |
| AWS | VPC, NAT, EKS, ECR, IAM/OIDC, S3 state, DynamoDB state locking, and Secrets Manager. |
| Kubernetes, kubectl, and Kustomize | Validate manifests, configure cluster access, apply resources, and wait for application rollouts. |
| CodeQL | JavaScript/TypeScript code analysis. |
| Trivy | Container-image scanning in CI/deploy and Terraform/Kubernetes configuration scanning. |
| OWASP ZAP | Baseline dynamic scans of the running local web app and API route in CI. |
| Gitleaks | Secret scanning in the security workflow and the configured pre-commit hook. |
| GitHub Dependency Review | Reject pull-request dependency changes at high severity or above. |
| AWS CLI and GitHub AWS actions | OIDC role assumption, ECR login, EKS kubeconfig, and reading the database secret during deployment. |
| `jq`, `sed`, shell utilities | Summarize Terraform plan actions, substitute release image tags in deployment manifests, and support workflow steps. |
| Managed PostgreSQL and optional ingress-nginx | External runtime prerequisites; neither service is installed/provisioned by the checked-in Terraform/Kubernetes configuration. |

## 6. Important boundaries and operational notes

- The local Compose stack is isolated from the AWS/EKS runtime. Compose publishes
  only the web port on loopback; the API and database have no host-published
  ports. `POSTGRES_PASSWORD` is supplied locally through `.env`.
- Production database setup is a separate operator action: initialize it with
  `backend/db/init.sql`, enable TLS, restrict network access to the workloads,
  and store the complete connection URL in Secrets Manager.
- The deploy workflow transfers that secret value into a Kubernetes Secret at
  deployment time. The Terraform configuration grants the deploy role access to
  the configured secret ARN; the API consumes the Kubernetes Secret, not AWS
  credentials.
- EKS allows the configured trusted operator CIDRs and NAT egress IPs to reach
  its public API endpoint. Nodes use private subnets. The self-hosted deployment
  runner is expected to be inside the VPC.
- `k8s/network-policy.yaml` permits ingress from an `ingress-nginx` namespace,
  but this repository does not install an ingress controller or define an
  Ingress. Follow the README's `kubectl port-forward` instructions unless an
  ingress layer is provisioned separately.
- EKS, EC2, and NAT gateways may incur charges. Review and approve Terraform
  plans; destroy demo infrastructure when it is no longer needed.
