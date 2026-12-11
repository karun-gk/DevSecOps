variable "aws_region" {
  description = "Region for the Terraform state bucket and lock table."
  type        = string
  default     = "us-east-1"
}

variable "state_bucket_name" {
  description = "Globally unique S3 bucket name for the Terraform state."
  type        = string

  validation {
    condition     = length(var.state_bucket_name) >= 3 && length(var.state_bucket_name) <= 63
    error_message = "The state bucket name must be between 3 and 63 characters."
  }
}

variable "github_repository" {
  description = "GitHub repository in owner/name form."
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "Set github_repository to owner/name."
  }
}

variable "terraform_apply_policy_arn" {
  description = "ARN of a reviewed, least-privilege IAM policy granting the Terraform apply role only the project infrastructure permissions it needs."
  type        = string
}
