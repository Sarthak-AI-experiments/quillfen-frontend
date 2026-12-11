# Branding

This codebase is white-label. It ships with neutral placeholder branding
(`Acme One` / `Acme Software` / `Acme` / `example.com`). See `crm-api/BRANDING.md`
for what each placeholder means.

## Rebrand for a client

```bash
python3 scripts/rebrand.py --product "Nimbus HR" --company "Nimbus Technologies" \
  --company2 "Nimbus Services" --short Nimbus --slug nimbus --domain nimbus.io --dry-run
```

Use the same values as for crm-api.

## Things the script does not do

1. **Logos and icons** in `public/`. Replace them with the client's artwork, keeping the file names:
   - `brand-lockup.png` (dark text, light theme) and `brand-lockup-dark.png` (white text): about 4:1, transparent
   - `brand-mark.png` (336²), `icon-512.png`, `icon-192.png`, `apple-touch-icon.png` (180²), `favicon.png` (32²), `logo.svg`
   - `brand/acme-software.png`, `brand/acme-solutions.png`: entity logos
2. **Brand colours**: `tailwind.config.ts` and `src/app/globals.css`.
3. **Privacy policy**: `public/privacy.html` needs the client's legal name, address and contact.
4. **Deploy**: `.github/workflows/*` and `DEPLOYMENT.md` have `<placeholders>` for the
   client's AWS account, CloudFront distribution and domains.
