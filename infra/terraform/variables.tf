variable "aws_region" {
  description = "AWS region for the demo EKS cluster."
  type        = string
  default     = "us-east-1"
}

variable "cluster_name" {
  description = "Unique name for this EKS cluster."
  type        = string
  default     = "fieldnotes-demo"
}

variable "environment" {
  description = "Environment label applied to provisioned resources."
  type        = string
  default     = "demo"
}

variable "operator_api_cidrs" {
  description = "Trusted operator public IPv4 addresses allowed to reach the Kubernetes API, expressed as /32 CIDRs."
  type        = list(string)

  validation {
    condition = length(var.operator_api_cidrs) > 0 && alltrue([
      for cidr in var.operator_api_cidrs : can(cidrhost(cidr, 0)) && endswith(cidr, "/32")
    ])
    error_message = "Provide at least one valid trusted IPv4 address as a /32; do not expose the EKS API to the whole internet."
  }
}

variable "github_repository" {
  description = "GitHub repository in owner/name form allowed to deploy from its main branch."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Set github_repository to owner/name."
  }
}

variable "database_secret_arn" {
  description = "ARN of the Secrets Manager secret containing the PostgreSQL DATABASE_URL."
  type        = string
}
