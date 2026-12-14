# Fieldnotes — DevSecOps portfolio

Fieldnotes is an original, read-only three-tier web application used to demonstrate secure software delivery: a static frontend, a Node.js API, and PostgreSQL. It includes local Compose development, hardened Kubernetes manifests, AWS EKS/ECR Terraform, and approval-gated infrastructure updates.

## Architecture

```text
Browser → Nginx frontend → Express API → PostgreSQL
                   │
        GitHub Actions + CodeQL + Trivy + ZAP
                   │
       Terraform plan → review → protected apply
                   │
                AWS EKS + ECR
```

For the full runtime, AWS/Kubernetes, CI/CD, security, and repository-file
diagrams, see the [complete architecture guide](docs/architecture.md).
For a client-facing walkthrough of the architecture, security strategy, access
model, cost levers, and delivery governance, see the
[Fieldnotes client briefing](docs/Fieldnotes-Client-Overview.pptx).

## Run locally

Requirements: Docker Compose.

```powershell
Copy-Item .env.example .env
# Replace the sample with a URL-safe local password.
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). PostgreSQL is only reachable on the Compose network; the API exposes read-only health and posts endpoints.

## Security and delivery

- CI runs API tests, JavaScript checks, `npm audit`, Terraform validation, container builds, Trivy image scans, and OWASP ZAP baseline scans of the live web/API.
- Scheduled and change-triggered checks run CodeQL, dependency review, Gitleaks, and Trivy configuration scans.
- Kubernetes workloads use non-root identities, read-only filesystems, dropped capabilities, resource limits, probes, restricted Pod Security labels, and network policies.
- GitHub Actions uses OIDC, immutable image tags, and protected environments; no cloud keys or database URL are committed.
- Protect `main` with pull-request reviews and required CI/security checks. Restrict the `production` environment to `main` and require approvers.

## Infrastructure change approval

Changes under `infra/terraform/` automatically create a Terraform plan on pull requests. The workflow publishes a full human-readable plan artifact and resource action counts; it never applies a PR plan. When an infrastructure change is merged to `main`, it creates a fresh plan, then pauses at the protected `production` environment. Review the plan artifact and approve the job to apply that exact saved plan.

The plan artifact can contain sensitive Terraform state values. Keep repository access restricted to trusted collaborators, do not put secret values in Terraform, and retain the artifact for only the configured short period.

The workflow requires:

- An S3 state bucket with versioning/encryption and a DynamoDB state-lock table.
- A GitHub OIDC plan role with read-only AWS permissions plus access to that state bucket and lock table.
- A separate GitHub OIDC apply role with state access and a reviewed, least-privilege infrastructure policy. Do not use `AdministratorAccess`.
- GitHub repository variables: `TF_STATE_BUCKET`, `TF_STATE_REGION`, `TF_STATE_LOCK_TABLE`, `TF_PLAN_ROLE_ARN`, `TF_APPLY_ROLE_ARN`, `AWS_REGION`, `OPERATOR_API_CIDRS` (JSON list such as `["203.0.113.10/32"]`), and `DATABASE_SECRET_ARN`.
- A GitHub `production` environment restricted to the `main` branch, with required reviewers.

### Bootstrap the backend and OIDC roles

`infra/bootstrap/` creates the encrypted/versioned private S3 state bucket, DynamoDB lock table, GitHub OIDC provider, read-only plan role, and apply role. The apply role attaches the custom policy ARN you provide; create and review that policy before running the bootstrap.

```powershell
Set-Location infra/bootstrap
Copy-Item terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars with a globally unique bucket, repository, and reviewed policy ARN.
terraform init
terraform plan
terraform apply
terraform output
```

The bootstrap's initial Terraform state is local; store it securely and back it up. Set the GitHub variables from the Terraform outputs before running the plan workflow. For the main infrastructure, the workflow uses the S3 backend and DynamoDB locking.

## AWS application infrastructure (optional; billable)

`infra/terraform/` provisions EKS, ECR, the application deploy role, and namespace-scoped cluster access. It does **not** create PostgreSQL. Use a managed PostgreSQL database, initialize it with [`backend/db/init.sql`](backend/db/init.sql), restrict network access to the EKS workloads, enable TLS, and store the complete connection URL in AWS Secrets Manager.

Set up the database and create the `production` namespace once with a cluster-admin identity:

```bash
kubectl apply -f k8s/namespace.yaml
```

The Terraform plan workflow needs `TF_VAR_operator_api_cidrs` and `DATABASE_SECRET_ARN` as configured above. After EKS is provisioned, set these additional repository variables from Terraform outputs:

- `AWS_ROLE_ARN` = `github_deploy_role_arn`
- `AWS_REGION` = `cluster_region`
- `EKS_CLUSTER_NAME` = `cluster_name`
- `API_ECR_REPOSITORY` = `api_ecr_repository_url`
- `WEB_ECR_REPOSITORY` = `web_ecr_repository_url`

The deploy workflow is manual, uses the `production` environment, and targets a self-hosted Linux runner labelled `fieldnotes-vpc` inside the VPC. Install Docker, AWS CLI, and kubectl on that runner. To view the service without making it public, use an authorized network to run `kubectl port-forward -n fieldnotes svc/web 8080:8080`.

EKS, EC2, and NAT gateways have ongoing charges. Review each plan before approval and destroy demo infrastructure when it is no longer needed.

## Project layout

| Directory | Contents |
|---|---|
| `backend/` | Express API, PostgreSQL schema, tests, non-root image |
| `frontend/` | Responsive static UI and hardened Nginx image |
| `infra/bootstrap/` | Terraform state backend and GitHub OIDC role bootstrap |
| `infra/terraform/` | EKS, ECR, and application deployment role |
| `k8s/` | Restricted namespace, deployments, services, and network policies |
| `.github/workflows/` | CI, security, app deploy, and plan/approval/apply workflows |
