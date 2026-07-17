import {createAuthClient} from 'better-auth/react';
import {inferAdditionalFields, magicLinkClient} from 'better-auth/client/plugins';
import {passkeyClient} from '@better-auth/passkey/client';
import type {Auth} from '../server/auth';

export const authClient = createAuthClient({
    baseURL: window.location.origin,
    plugins: [magicLinkClient(), passkeyClient(), inferAdditionalFields<Auth>()],
});
