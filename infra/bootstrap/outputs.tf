output "state_bucket_name" {
  value = aws_s3_bucket.terraform_state.id
}

output "state_lock_table_name" {
  value = aws_dynamodb_table.terraform_lock.name
}

output "terraform_plan_role_arn" {
  value = aws_iam_role.terraform_plan.arn
}

output "terraform_apply_role_arn" {
  value = aws_iam_role.terraform_apply.arn
}

output "github_oidc_provider_arn" {
  value = aws_iam_openid_connect_provider.github.arn
}
