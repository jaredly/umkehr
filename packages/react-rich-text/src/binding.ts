import {type RichTextImportSnapshot} from '@umkehr/richtext';
import type {RichTextJsonValue, RichTextRenderView} from '@umkehr/peritext';

export type RichTextBinding = {
    view: RichTextRenderView;
    commands: {
        insert(index: number, text: string): void;
        delete(start: number, end: number): void;
        mark(
            start: number,
            end: number,
            markType: string,
            value: RichTextJsonValue,
            preset?: 'inclusive' | 'exclusive' | 'none',
        ): void;
        unmark(
            start: number,
            end: number,
            markType: string,
            preset?: 'inclusive' | 'exclusive' | 'none',
        ): void;
        replace(snapshot: RichTextImportSnapshot): void;
    };
};
