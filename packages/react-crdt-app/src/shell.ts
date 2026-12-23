import type {ReactElement} from 'react';

export type AppShellControls = {
    documentPicker?: ReactElement;
    statusMessage?: ReactElement | null;
};

export type RenderAppShellHeader = (controls?: AppShellControls) => ReactElement;

export function readActiveDocIdFromSearch(search: string, fallbackDocId: string) {
    return readOptionalActiveDocIdFromSearch(search) ?? fallbackDocId;
}

export function readOptionalActiveDocIdFromSearch(search: string) {
    return new URLSearchParams(search).get('doc')?.trim() || undefined;
}

export function urlWithActiveDocId(href: string, docId: string) {
    const url = new URL(href);
    if (docId.trim()) url.searchParams.set('doc', docId.trim());
    else url.searchParams.delete('doc');
    url.hash = '';
    return `${url.pathname}${url.search}`;
}
