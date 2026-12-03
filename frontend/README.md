# Hospital Workflow Management System — Frontend

React + TypeScript SPA for the Hospital Workflow & Management System backend
(FastAPI, served from this repo). Phase 1, Batch 1: tooling foundation only —
no module screens yet.

## Stack

- React 19 + TypeScript (strict, project references via `tsc -b`)
- Vite 8 (`@vitejs/plugin-react`)
- Tailwind CSS v4 via `@tailwindcss/vite` (no `tailwind.config.js` — theme lives
  in `src/index.css` CSS variables)
- shadcn/ui (radix-nova style, `components.json`, `@/` → `src/` alias)
- oxlint for linting

## Commands

```bash
npm install        # install dependencies
npm run dev        # dev server → http://localhost:5173
npm run build      # typecheck (tsc -b) + production build → dist/
npm run preview    # serve the production build locally
npm run lint       # oxlint
```

## Conventions

- UI primitives live in `src/components/ui/` (shadcn). Add more with
  `npx shadcn@latest add <component>` — the `@/` alias is configured in
  `tsconfig.json`, `tsconfig.app.json`, and `vite.config.ts`; keep all three in
  sync.
- Design tokens (colors, radius, fonts) are CSS variables in `src/index.css`
  (`:root` / `.dark`). Hospital theme: navy primary, light-grey background.
- Import aliases: `@/…` resolves to `src/…`.
- The production build outputs to `frontend/dist`, which the FastAPI backend
  serves as the SPA when present (`app/main.py`).
