# Todos App

Private source-export package for todo registrations and the server-backed standalone.

```sh
pnpm --filter @umkehr/app-todos dev
pnpm --filter @umkehr/app-todos build
pnpm --filter @umkehr/app-todos test
```

The root exports the current, v1, and v3 registrations plus pure migration inputs. Importing it
does not execute the standalone bootstrap.
