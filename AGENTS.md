# Agent operating contract

Read `README.md`, `docs/development.md`, and `docs/status/current.yaml`; for UI changes also read `docs/design.md`. Run `pnpm check` and `git status --short --branch` before implementation.

This repository owns the browser UI and PWA shell. It may depend on released `@hustcateam/protocol` versions but must not import the domain engine or server internals. Never send complete hidden state to the browser and hide it with CSS.

The service worker may cache the public application shell and licensed static assets. It must bypass `/api/`, authentication, room snapshots, private cards, and identity-bearing responses. Update tests and `docs/status/current.yaml` before handoff.
