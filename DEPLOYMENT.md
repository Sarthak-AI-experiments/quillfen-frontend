# CRM Web Deployment Guide

## Infrastructure Overview

| Component | Value |
|-----------|-------|
| AWS Account | `<AWS_ACCOUNT_ID>` (Production Master) |
| Region | `us-west-2` |
| EB Application | `crm-web` |
| EB Environment | `crm-web-prod` |
| EB URL | `<crm-web-env>.elasticbeanstalk.com` |
| CloudFront | `<distribution>.cloudfront.net` (ID: `<CLOUDFRONT_DISTRIBUTION_ID>`) |
| Public Domain | `crm.example.com` |
| Instance Type | `t3.micro` (SingleInstance mode) |

## Backend API

| Component | Value |
|-----------|-------|
| EB Application | `crm-api` |
| EB Environment | `crm-api-prod` |
| EB URL | `<crm-api-env>.elasticbeanstalk.com` |
| Database | `crm-postgres.cdmkx2dzoskc.us-west-2.rds.amazonaws.com` |
| DB Instance | RDS PostgreSQL 13.23 (`db.t3.micro`) |

## Monthly Cost Estimate

| Service | Cost |
|---------|------|
| EB crm-web (t3.micro) | ~$8 |
| EB crm-api (t3.micro) | ~$8 |
| RDS PostgreSQL (db.t3.micro, 20GB) | ~$13 |
| CloudFront | ~$1-5 |
| Route 53 | ~$0.50 |
| **Total** | **~$30-35/mo** |

## CI/CD Setup

Auto-deploy on push to `main` branch is configured via GitHub Actions (`.github/workflows/deploy.yml`).

### Required GitHub Secrets

Go to your repo: **Settings → Secrets and variables → Actions** and add:

| Secret | Value |
|--------|-------|
| `AWS_ACCESS_KEY_ID` | Access key of `github-actions-deployer` IAM user |
| `AWS_SECRET_ACCESS_KEY` | Secret key of `github-actions-deployer` IAM user |
| `NEXT_PUBLIC_API_URL` | `https://crm.example.com/api` (or EB API URL) |

To create access keys for `github-actions-deployer`:
```bash
aws iam create-access-key --user-name github-actions-deployer
```

### Trigger Deployment

- Push to `main` → auto-deploy
- Manual: Actions tab → "Deploy CRM Web to Elastic Beanstalk" → Run workflow

## Manual Deployment (fallback)

```bash
# Build locally
pnpm install
pnpm build

# Package
zip -r deploy.zip . -x "*.git*" "node_modules/*" ".next/cache/*"

# Upload
aws elasticbeanstalk create-application-version \
  --application-name crm-web \
  --version-label v-$(date +%Y%m%d-%H%M%S) \
  --source-bundle S3Bucket=<bucket>,S3Key=deploy.zip

aws elasticbeanstalk update-environment \
  --environment-name crm-web-prod \
  --version-label v-$(date +%Y%m%d-%H%M%S)
```

## DNS Flow

```
User → crm.example.com
       ↓ (Route 53 CNAME)
       <distribution>.cloudfront.net
       ↓ (CloudFront)
       <crm-web-env>.elasticbeanstalk.com
       ↓ (Elastic Beanstalk)
       Next.js app on t3.micro
       ↓ (calls /api)
       <crm-api-env>.elasticbeanstalk.com
       ↓ (FastAPI)
       crm-postgres RDS
```

## Known Follow-ups

1. **SSL certificate for `crm.example.com`**: Create ACM cert in `us-east-1` and attach to CloudFront as alias
2. **CloudFront alias (CNAME)**: Add `crm.example.com` to CloudFront distribution aliases
3. **Apex-to-WWW pattern**: Main website has a CloudFront function for apex redirect — not needed for CRM subdomain
4. **Route 53 update**: Currently points to CloudFront, but CloudFront doesn't have CNAME alias yet — requests will return CloudFront's "mismatched host" error until ACM cert + alias added
5. **Deploy actual app code**: EB currently runs AWS sample app. Push to `main` to trigger real deployment
6. **Database migration**: Run `crm-api` Alembic migrations against RDS
7. **Health check endpoint**: Backend `crm-api` needs `/health` endpoint for EB health monitoring (currently RED)
