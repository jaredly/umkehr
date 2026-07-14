import type {PatchBuilderInternal} from '@umkehr/core';
import type {Context} from './react.js';

export type Updater<Current, Tag extends PropertyKey = 'type'> = PatchBuilderInternal<
    unknown,
    Current,
    Tag,
    void,
    Context
>;
