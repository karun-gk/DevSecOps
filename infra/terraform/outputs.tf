output "cluster_name" {
  description = "EKS cluster name."
  value       = module.eks.cluster_name
}

output "cluster_region" {
  description = "AWS region containing the EKS cluster."
  value       = var.aws_region
}

output "configure_kubectl" {
  description = "Command to configure kubectl for this cluster."
  value       = "aws eks update-kubeconfig --region ${var.aws_region} --name ${module.eks.cluster_name}"
}

output "github_deploy_role_arn" {
  description = "Set this as the AWS_ROLE_ARN Actions repository variable."
  value       = aws_iam_role.github_deploy.arn
}

output "api_ecr_repository_url" {
  description = "ECR repository for the API image."
  value       = aws_ecr_repository.api.repository_url
}

output "web_ecr_repository_url" {
  description = "ECR repository for the web image."
  value       = aws_ecr_repository.web.repository_url
}

output "database_secret_arn" {
  description = "Set this as the DATABASE_SECRET_ARN Actions repository variable."
  value       = var.database_secret_arn
}
