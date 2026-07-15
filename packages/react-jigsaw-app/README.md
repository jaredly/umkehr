# React Jigsaw App

Shared jigsaw domain logic, board UI, creator component, artifacts, catalog, and tooling. It does
not depend on a persistence architecture or a deployable app.

```ts
import {JigsawBoardCreator, generateJigsawBoard} from '@umkehr/react-jigsaw-app';
```

Catalog and benchmark commands are `catalog:generate`, `catalog:difficulty`, and
`pack:benchmark` on this package.
