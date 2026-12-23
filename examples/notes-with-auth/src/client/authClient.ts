import {createAuthClient} from 'better-auth/react';
import {inferAdditionalFields, magicLinkClient} from 'better-auth/client/plugins';
import {passkeyClient} from '@better-auth/passkey/client';
import type {AuthenticatedCrdtAuth} from '@umkehr/crdt-server-with-auth';

export const authClient = createAuthClient({
    baseURL: window.location.origin,
    plugins: [magicLinkClient(), passkeyClient(), inferAdditionalFields<AuthenticatedCrdtAuth>()],
});
