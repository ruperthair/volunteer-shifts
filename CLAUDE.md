# CLAUDE.md

Spec-first demo: all behaviour is defined in `openspec/`. Read the relevant spec before changing code.

- Keep OpenSpec artifacts as short as possible; the rules are in `openspec/config.yaml`.
- Change behaviour through an OpenSpec change (`/openspec-propose`), never by editing code alone.
- Run `openspec validate --strict` before every commit that touches `openspec/`.
- Stack is fixed: AWS serverless with CDK (TypeScript), Lambda on Node 26 (`Runtime.NODEJS_26_X`, not `NODEJS_LATEST`).
- The CloudFront distribution must stay eligible for the Free flat-rate plan: AWS-managed cache and origin request policies only, no WAF rule groups, at most 5 WAF rules.
- Never commit secrets. OAuth client secrets live in Secrets Manager; installer settings live in `config/deploy.json`.
