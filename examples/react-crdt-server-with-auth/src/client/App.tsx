import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {FileText, Globe2, KeyRound, Lock, LogOut, Mail, Plus, RefreshCw, Settings, ShieldCheck, Trash2, UserPlus, UserRound, X} from 'lucide-react';
import {authClient} from './authClient';
import {NoteEditor, PublicNoteViewer, type EditableDocument} from './NoteEditor';
import {
    authenticatedNotesApp,
    authenticatedNotesSchemaFingerprint,
    authenticatedNotesSchemaFingerprintHash,
} from '../app/authenticatedNotes';
import {
    hydrateCrdtDocumentForApp,
    validateSerializableCrdtDocument,
    validateSerializedArtifacts,
    type ArtifactManifestEntry,
} from '@umkehr/crdt-app';

type Notice = {tone: 'info' | 'error' | 'success'; message: string} | null;
type PasskeyRecord = {id: string; name?: string; createdAt?: string};
type SessionRecord = {id: string; token: string; userAgent?: string; createdAt: string};
type FreshAction = {kind: 'remove-passkey'; id: string} | {kind: 'archive-account'};
type DocumentRecord = {
    docId: string;
    title: string;
    appId: string;
    public: boolean;
    accessLevel: 'read' | 'write' | 'admin';
    branchCount: number;
    eventCount: number;
};

export function App() {
    const session = authClient.useSession();
    if (session.isPending) return <LoadingScreen />;
    if (!session.data) {
        const params = new URLSearchParams(window.location.search);
        const publicDocId = params.get('doc');
        const publicBranchId = params.get('branch');
        if (publicDocId || publicBranchId) {
            return publicDocId && publicBranchId
                ? <PublicDocument docId={publicDocId} branchId={publicBranchId} />
                : <PublicLinkError />;
        }
        return <SignInScreen />;
    }
    if (!session.data.user.profileComplete) {
        return <ProfileSetup onComplete={() => void session.refetch()} />;
    }
    return <AccountWorkspace session={session.data} onSessionChange={() => void session.refetch()} />;
}

function LoadingScreen() {
    return (
        <main className="centeredPage" aria-label="Loading account">
            <RefreshCw className="spin" aria-hidden="true" />
        </main>
    );
}

function SignInScreen() {
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get('invite') ?? undefined;
    const [email, setEmail] = useState(params.get('email') ?? '');
    const [notice, setNotice] = useState<Notice>(null);
    const [pending, setPending] = useState(false);

    async function requestLink(event: FormEvent) {
        event.preventDefault();
        setPending(true);
        setNotice(null);
        const result = await authClient.signIn.magicLink({
            email: email.trim(),
            name: email.trim(),
            callbackURL: inviteToken ? `/?invite=${encodeURIComponent(inviteToken)}&email=${encodeURIComponent(email.trim())}` : '/',
            metadata: inviteToken ? {inviteToken} : undefined,
        });
        setPending(false);
        if (result.error) {
            setNotice({tone: 'error', message: result.error.message ?? 'Unable to send a sign-in link.'});
            return;
        }
        setNotice({tone: 'success', message: 'Check your email for a single-use sign-in link.'});
    }

    async function signInWithPasskey() {
        setPending(true);
        setNotice(null);
        const result = await authClient.signIn.passkey();
        setPending(false);
        if (result.error) {
            setNotice({tone: 'error', message: result.error.message ?? 'Passkey sign-in failed.'});
        }
    }

    return (
        <main className="authPage">
            <section className="authPanel" aria-labelledby="sign-in-title">
                <div className="productMark"><ShieldCheck aria-hidden="true" /> Umkehr</div>
                <h1 id="sign-in-title">Sign in to documents</h1>
                <form onSubmit={requestLink} className="formStack">
                    <label>
                        Email
                        <span className="inputWithIcon">
                            <Mail aria-hidden="true" />
                            <input
                                type="email"
                                autoComplete="email webauthn"
                                value={email}
                                onChange={event => setEmail(event.target.value)}
                                required
                                autoFocus
                            />
                        </span>
                    </label>
                    <button className="primaryButton" type="submit" disabled={pending || !email.trim()}>
                        <Mail aria-hidden="true" /> Send magic link
                    </button>
                </form>
                <div className="divider"><span>or</span></div>
                <button className="secondaryButton" type="button" disabled={pending} onClick={signInWithPasskey}>
                    <KeyRound aria-hidden="true" /> Use a passkey
                </button>
                <NoticeView notice={notice} />
            </section>
        </main>
    );
}

function ProfileSetup({onComplete}: {onComplete(): void}) {
    const [displayName, setDisplayName] = useState('');
    const [notice, setNotice] = useState<Notice>(null);
    const [pending, setPending] = useState(false);

    async function submit(event: FormEvent) {
        event.preventDefault();
        setPending(true);
        const response = await apiFetch('/api/profile', {
            method: 'PATCH',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({displayName}),
        });
        setPending(false);
        if (!response.ok) {
            setNotice({tone: 'error', message: await responseError(response)});
            return;
        }
        onComplete();
    }

    return (
        <main className="authPage">
            <section className="authPanel" aria-labelledby="profile-title">
                <div className="productMark"><UserRound aria-hidden="true" /> Account profile</div>
                <h1 id="profile-title">Choose a display name</h1>
                <form onSubmit={submit} className="formStack">
                    <label>
                        Display name
                        <input
                            value={displayName}
                            onChange={event => setDisplayName(event.target.value)}
                            maxLength={80}
                            required
                            autoFocus
                        />
                    </label>
                    <button className="primaryButton" type="submit" disabled={pending || !displayName.trim()}>
                        Continue
                    </button>
                </form>
                <NoticeView notice={notice} />
            </section>
        </main>
    );
}

function AccountWorkspace({
    session,
    onSessionChange,
}: {
    session: NonNullable<ReturnType<typeof authClient.useSession>['data']>;
    onSessionChange(): void;
}) {
    const [notice, setNotice] = useState<Notice>(null);
    const [passkeys, setPasskeys] = useState<PasskeyRecord[]>([]);
    const [sessions, setSessions] = useState<SessionRecord[]>([]);
    const [passkeyName, setPasskeyName] = useState('');
    const [displayName, setDisplayName] = useState(session.user.name);
    const [newEmail, setNewEmail] = useState('');
    const [freshAction, setFreshAction] = useState<FreshAction | null>(null);
    const [view, setView] = useState<'documents' | 'account'>('documents');
    const [activeDocument, setActiveDocument] = useState<EditableDocument | null>(null);
    const [sharingDocument, setSharingDocument] = useState<DocumentRecord | null>(null);

    const loadPasskeys = useCallback(async () => {
        const response = await apiFetch('/api/auth/passkey/list-user-passkeys');
        if (response.ok) setPasskeys((await response.json()) as PasskeyRecord[]);
    }, []);

    const loadSessions = useCallback(async () => {
        const response = await apiFetch('/api/auth/list-sessions');
        if (response.ok) setSessions((await response.json()) as SessionRecord[]);
    }, []);

    useEffect(() => {
        void loadPasskeys();
        void loadSessions();
    }, [loadPasskeys, loadSessions]);

    useEffect(() => {
        const pending = window.sessionStorage.getItem('umkehr:fresh-action');
        if (!pending || new URLSearchParams(window.location.search).get('reauth') !== '1') return;
        window.sessionStorage.removeItem('umkehr:fresh-action');
        window.history.replaceState({}, '', '/');
        const action = JSON.parse(pending) as FreshAction;
        void retryFreshAction(action);
    }, []);

    useEffect(() => {
        const token = new URLSearchParams(window.location.search).get('invite');
        if (!token) return;
        void apiFetch('/api/invites/document/accept', {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({token}),
        }).then(async response => {
            if (!response.ok) {
                setNotice({tone: 'error', message: await responseError(response)});
                return;
            }
            window.history.replaceState({}, '', '/');
            setNotice({tone: 'success', message: 'Document invitation accepted.'});
            setView('documents');
        });
    }, []);

    useEffect(() => {
        const docId = new URLSearchParams(window.location.search).get('doc');
        if (!docId) return;
        void apiFetch('/api/documents').then(async response => {
            if (!response.ok) return;
            const body = (await response.json()) as {documents: DocumentRecord[]};
            const match = body.documents.find(item => item.docId === docId);
            if (match) setActiveDocument(match);
        });
    }, []);

    async function updateProfile(event: FormEvent) {
        event.preventDefault();
        const response = await apiFetch('/api/profile', {
            method: 'PATCH',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({displayName}),
        });
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        setNotice({tone: 'success', message: 'Profile updated.'});
        onSessionChange();
    }

    async function addPasskey(event: FormEvent) {
        event.preventDefault();
        setNotice(null);
        const result = await authClient.passkey.addPasskey({name: passkeyName.trim() || undefined});
        if (result.error) {
            setNotice({tone: 'error', message: result.error.message ?? 'Unable to add passkey.'});
            return;
        }
        setPasskeyName('');
        setNotice({tone: 'success', message: 'Passkey added.'});
        await loadPasskeys();
    }

    async function removePasskey(id: string) {
        const response = await apiFetch('/api/auth/passkey/delete-passkey', {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({id}),
        });
        if (!response.ok) {
            const error = await readApiError(response);
            if (error.code === 'fresh-auth-required') {
                setFreshAction({kind: 'remove-passkey', id});
                return;
            }
            setNotice({tone: 'error', message: error.message});
            return;
        }
        await loadPasskeys();
    }

    async function requestEmailChange(event: FormEvent) {
        event.preventDefault();
        const result = await authClient.changeEmail({newEmail: newEmail.trim(), callbackURL: '/'});
        if (result.error) {
            setNotice({tone: 'error', message: result.error.message ?? 'Unable to change email.'});
            return;
        }
        setNewEmail('');
        setNotice({tone: 'info', message: 'Check your email to verify the change.'});
    }

    async function revokeSession(token: string) {
        const response = await apiFetch('/api/auth/revoke-session', {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({token}),
        });
        if (!response.ok) {
            setNotice({tone: 'error', message: await responseError(response)});
            return;
        }
        await loadSessions();
    }

    async function archiveAccount() {
        if (!window.confirm('Archive this account and remove all document access?')) return;
        await performArchive();
    }

    async function performArchive() {
        const response = await apiFetch('/api/account/archive', {method: 'POST'});
        if (!response.ok) {
            const error = await readApiError(response);
            if (error.code === 'fresh-auth-required') {
                setFreshAction({kind: 'archive-account'});
                return;
            }
            setNotice({tone: 'error', message: error.message});
            return;
        }
        window.location.assign('/');
    }

    async function retryFreshAction(action: FreshAction) {
        setFreshAction(null);
        if (action.kind === 'remove-passkey') await removePasskey(action.id);
        else await performArchive();
    }

    function openDocument(document: EditableDocument) {
        window.history.pushState({}, '', `/?doc=${encodeURIComponent(document.docId)}`);
        setActiveDocument(document);
    }

    function closeDocument() {
        window.history.pushState({}, '', '/');
        setActiveDocument(null);
    }

    if (activeDocument) {
        return <NoteEditor document={activeDocument} userId={session.user.id} displayName={session.user.name} onBack={closeDocument} />;
    }

    return (
        <div className="appShell">
            <header className="topBar">
                <div className="productMark"><ShieldCheck aria-hidden="true" /> Umkehr Documents</div>
                <div className="accountIdentity">
                    <span>{session.user.name}</span>
                    <button className="iconButton" type="button" title="Sign out" onClick={() => void authClient.signOut()}>
                        <LogOut aria-hidden="true" />
                    </button>
                </div>
            </header>
            <main className="workspace">
                <nav className="sideNav" aria-label="Account navigation">
                    <button className={`navItem ${view === 'documents' ? 'active' : ''}`} type="button" onClick={() => setView('documents')}>
                        <FileText aria-hidden="true" /> Documents
                    </button>
                    <button className={`navItem ${view === 'account' ? 'active' : ''}`} type="button" onClick={() => setView('account')}>
                        <UserRound aria-hidden="true" /> Account
                    </button>
                </nav>
                {view === 'documents' ? <DocumentsPage userId={session.user.id} onOpen={openDocument} onShare={setSharingDocument} /> : (
                <section className="settingsPage" aria-labelledby="account-heading">
                    <div className="pageHeading">
                        <div>
                            <h1 id="account-heading">Account</h1>
                            <p>{session.user.email}</p>
                        </div>
                    </div>
                    <NoticeView notice={notice} />
                    <section className="settingsSection">
                        <h2>Profile</h2>
                        <form className="inlineForm" onSubmit={updateProfile}>
                            <label>Display name<input value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={80} /></label>
                            <button className="secondaryButton" type="submit">Save</button>
                        </form>
                    </section>
                    <section className="settingsSection">
                        <h2>Passkeys</h2>
                        <div className="itemList">
                            {passkeys.length === 0 ? <p className="emptyState">No passkeys enrolled.</p> : null}
                            {passkeys.map(passkey => (
                                <div className="listRow" key={passkey.id}>
                                    <KeyRound aria-hidden="true" />
                                    <span>{passkey.name || 'Passkey'}</span>
                                    <button className="iconButton danger" type="button" title="Remove passkey" onClick={() => void removePasskey(passkey.id)}>
                                        <Trash2 aria-hidden="true" />
                                    </button>
                                </div>
                            ))}
                        </div>
                        <form className="inlineForm" onSubmit={addPasskey}>
                            <label>Passkey name<input value={passkeyName} onChange={event => setPasskeyName(event.target.value)} placeholder="Work laptop" /></label>
                            <button className="secondaryButton" type="submit"><Plus aria-hidden="true" /> Add passkey</button>
                        </form>
                    </section>
                    <section className="settingsSection">
                        <h2>Email</h2>
                        <form className="inlineForm" onSubmit={requestEmailChange}>
                            <label>New email<input type="email" value={newEmail} onChange={event => setNewEmail(event.target.value)} required /></label>
                            <button className="secondaryButton" type="submit">Verify change</button>
                        </form>
                    </section>
                    <section className="settingsSection">
                        <h2>Sessions</h2>
                        <div className="itemList">
                            {sessions.map(item => (
                                <div className="listRow" key={item.id}>
                                    <ShieldCheck aria-hidden="true" />
                                    <span>{item.id === session.session.id ? 'This session' : item.userAgent || 'Signed-in device'}</span>
                                    {item.id === session.session.id ? null : (
                                        <button className="iconButton danger" type="button" title="Revoke session" onClick={() => void revokeSession(item.token)}>
                                            <LogOut aria-hidden="true" />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                    <section className="settingsSection dangerZone">
                        <h2>Archive account</h2>
                        <p>Sessions, passkeys, invitations, and document access will be removed.</p>
                        <button className="dangerButton" type="button" onClick={archiveAccount}><Trash2 aria-hidden="true" /> Archive account</button>
                    </section>
                </section>
                )}
            </main>
            {freshAction ? (
                <FreshAuthDialog
                    email={session.user.email}
                    action={freshAction}
                    onCancel={() => setFreshAction(null)}
                    onComplete={() => retryFreshAction(freshAction)}
                />
            ) : null}
            {sharingDocument ? (
                <AccessPanel
                    document={sharingDocument}
                    currentUserId={session.user.id}
                    onClose={() => setSharingDocument(null)}
                />
            ) : null}
        </div>
    );
}

function DocumentsPage({
    userId,
    onOpen,
    onShare,
}: {
    userId: string;
    onOpen(document: EditableDocument): void;
    onShare(document: DocumentRecord): void;
}) {
    const [documents, setDocuments] = useState<DocumentRecord[]>([]);
    const [title, setTitle] = useState('');
    const [notice, setNotice] = useState<Notice>(null);

    const loadDocuments = useCallback(async () => {
        const response = await apiFetch('/api/documents');
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        const body = (await response.json()) as {documents: DocumentRecord[]};
        setDocuments(body.documents);
    }, []);

    useEffect(() => {
        void loadDocuments();
    }, [loadDocuments]);

    async function createDocument(event: FormEvent) {
        event.preventDefault();
        const response = await apiFetch('/api/documents', {
            method: 'POST',
            headers: {'content-type': 'application/json'},
            body: JSON.stringify({
                title,
                appId: authenticatedNotesApp.id,
                schemaVersion: authenticatedNotesApp.schemaVersion,
                schemaFingerprint: authenticatedNotesSchemaFingerprint,
                schemaFingerprintHash: authenticatedNotesSchemaFingerprintHash,
            }),
        });
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        setTitle('');
        setNotice({tone: 'success', message: 'Document created.'});
        await loadDocuments();
    }

    return (
        <section className="settingsPage" aria-labelledby="documents-heading">
            <div className="pageHeading">
                <div>
                    <h1 id="documents-heading">Documents</h1>
                    <p>Documents you can read or edit.</p>
                </div>
            </div>
            <form className="inlineForm createDocumentForm" onSubmit={createDocument}>
                <label>Document title<input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required /></label>
                <button className="primaryButton" type="submit"><Plus aria-hidden="true" /> Create</button>
            </form>
            <NoticeView notice={notice} />
            <div className="documentList">
                {documents.length === 0 ? <p className="emptyState">No documents available.</p> : null}
                {documents.map(document => (
                    <div className="documentRow" key={document.docId}>
                        <button className="documentOpen" type="button" onClick={() => onOpen(document)}>
                            <span className="documentIcon"><FileText aria-hidden="true" /></span>
                            <span className="documentDetails">
                                <strong>{document.title}</strong>
                                <small>{document.branchCount} branches, {document.eventCount} events</small>
                            </span>
                        </button>
                        <span className="documentAccess">
                            {document.public ? <Globe2 aria-hidden="true" /> : <Lock aria-hidden="true" />}
                            {document.accessLevel}
                        </span>
                        {document.accessLevel === 'admin' ? (
                            <button className="iconButton" type="button" title="Manage access" onClick={() => onShare(document)}>
                                <Settings aria-hidden="true" />
                            </button>
                        ) : null}
                    </div>
                ))}
            </div>
        </section>
    );
}

type GrantRecord = {userId: string; displayName: string; email: string; accessLevel: 'read' | 'write' | 'admin'};
type InviteRecord = {id: string; invitedEmail: string; accessLevel: 'read' | 'write' | 'admin'; expiresAt: string};

function AccessPanel({document, currentUserId, onClose}: {document: DocumentRecord; currentUserId: string; onClose(): void}) {
    const [grants, setGrants] = useState<GrantRecord[]>([]);
    const [invites, setInvites] = useState<InviteRecord[]>([]);
    const [email, setEmail] = useState('');
    const [inviteLevel, setInviteLevel] = useState<'read' | 'write' | 'admin'>('read');
    const [isPublic, setIsPublic] = useState(document.public);
    const [notice, setNotice] = useState<Notice>(null);

    const load = useCallback(async () => {
        const response = await apiFetch(`/api/documents/${encodeURIComponent(document.docId)}/access`);
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        const body = (await response.json()) as {grants: GrantRecord[]; invites: InviteRecord[]};
        setGrants(body.grants);
        setInvites(body.invites);
    }, [document.docId]);

    useEffect(() => { void load(); }, [load]);

    async function changeGrant(userId: string, accessLevel: GrantRecord['accessLevel']) {
        const response = await apiFetch(`/api/documents/${encodeURIComponent(document.docId)}/access/${encodeURIComponent(userId)}`, {
            method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify({accessLevel}),
        });
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        await load();
    }

    async function removeGrant(userId: string) {
        const response = await apiFetch(`/api/documents/${encodeURIComponent(document.docId)}/access/${encodeURIComponent(userId)}`, {method: 'DELETE'});
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        await load();
    }

    async function togglePublic() {
        const next = !isPublic;
        setIsPublic(next);
        const response = await apiFetch(`/api/documents/${encodeURIComponent(document.docId)}/public`, {
            method: 'PATCH', headers: {'content-type': 'application/json'}, body: JSON.stringify({public: next}),
        });
        if (!response.ok) {
            setIsPublic(!next);
            setNotice({tone: 'error', message: await responseError(response)});
        }
    }

    async function invite(event: FormEvent) {
        event.preventDefault();
        const response = await apiFetch(`/api/documents/${encodeURIComponent(document.docId)}/invites`, {
            method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email, accessLevel: inviteLevel}),
        });
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        setEmail('');
        setNotice({tone: 'success', message: 'Invitation sent.'});
        await load();
    }

    async function cancelInvite(id: string) {
        const response = await apiFetch(`/api/documents/${encodeURIComponent(document.docId)}/invites/${encodeURIComponent(id)}`, {method: 'DELETE'});
        if (!response.ok) return setNotice({tone: 'error', message: await responseError(response)});
        await load();
    }

    return (
        <div className="modalBackdrop" role="presentation">
            <section className="modal accessModal" role="dialog" aria-modal="true" aria-labelledby="access-title">
                <header className="modalHeader"><div><h2 id="access-title">Manage access</h2><p>{document.title}</p></div><button className="iconButton" type="button" title="Close" onClick={onClose}><X aria-hidden="true" /></button></header>
                <label className="toggleRow"><input type="checkbox" checked={isPublic} onChange={() => void togglePublic()} /><span><strong>Public read</strong><small>Anyone with the link can read this document.</small></span></label>
                <h3>People</h3>
                <div className="accessList">
                    {grants.map(grant => (
                        <div className="accessRow" key={grant.userId}>
                            <span><strong>{grant.displayName}{grant.userId === currentUserId ? ' (you)' : ''}</strong><small>{grant.email}</small></span>
                            <select aria-label={`Access for ${grant.displayName}`} value={grant.accessLevel} onChange={event => void changeGrant(grant.userId, event.target.value as GrantRecord['accessLevel'])}><option value="read">Read</option><option value="write">Write</option><option value="admin">Admin</option></select>
                            <button className="iconButton danger" type="button" title="Revoke access" onClick={() => void removeGrant(grant.userId)}><Trash2 aria-hidden="true" /></button>
                        </div>
                    ))}
                </div>
                <form className="inviteForm" onSubmit={invite}>
                    <label>Email<input type="email" value={email} onChange={event => setEmail(event.target.value)} required /></label>
                    <label>Access<select value={inviteLevel} onChange={event => setInviteLevel(event.target.value as typeof inviteLevel)}><option value="read">Read</option><option value="write">Write</option><option value="admin">Admin</option></select></label>
                    <button className="secondaryButton" type="submit"><UserPlus aria-hidden="true" /> Invite</button>
                </form>
                {invites.length ? <><h3>Pending</h3><div className="accessList">{invites.map(inviteItem => <div className="accessRow" key={inviteItem.id}><span><strong>{inviteItem.invitedEmail}</strong><small>{inviteItem.accessLevel}</small></span><span /><button className="iconButton danger" type="button" title="Cancel invitation" onClick={() => void cancelInvite(inviteItem.id)}><X aria-hidden="true" /></button></div>)}</div></> : null}
                <NoticeView notice={notice} />
            </section>
        </div>
    );
}

type PublicSnapshotView = {
    revision: string;
    generatedAt: string;
    title: string;
    branchName: string;
    text: string;
};

function PublicDocument({docId, branchId}: {docId: string; branchId: string}) {
    const [snapshot, setSnapshot] = useState<PublicSnapshotView | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshDelayed, setRefreshDelayed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let timer: number | undefined;
        let etag: string | null = null;
        let retryMs = 5_000;
        let hasSnapshot = false;
        const controller = new AbortController();

        const schedule = (delay = 55_000 + Math.floor(Math.random() * 10_000)) => {
            window.clearTimeout(timer);
            if (!cancelled && !document.hidden) timer = window.setTimeout(() => void load(), delay);
        };
        const load = async () => {
            if (cancelled) return;
            try {
                const headers: HeadersInit = etag ? {'if-none-match': etag} : {};
                const response = await fetch(publicSnapshotPath(docId, branchId), {
                    credentials: 'omit',
                    headers,
                    signal: controller.signal,
                });
                if (response.status === 404) {
                    if (!cancelled) {
                        setSnapshot(null);
                        setError('This public document branch is unavailable.');
                    }
                    return;
                }
                if (response.status === 304) {
                    if (!cancelled) setRefreshDelayed(false);
                    retryMs = 5_000;
                    schedule();
                    return;
                }
                if (!response.ok) throw new Error(await responseError(response));
                const body = await response.json();
                const parsed = await parsePublicSnapshot(body, docId, branchId, controller.signal);
                if (!parsed) throw new Error('The public snapshot is invalid.');
                etag = response.headers.get('etag');
                retryMs = 5_000;
                if (!cancelled) {
                    hasSnapshot = true;
                    setSnapshot(parsed);
                    setError(null);
                    setRefreshDelayed(false);
                }
                schedule();
            } catch (loadError) {
                if (cancelled || controller.signal.aborted) return;
                setRefreshDelayed(true);
                if (!hasSnapshot) setError(loadError instanceof Error ? loadError.message : 'Unable to load the public document.');
                schedule(retryMs);
                retryMs = Math.min(retryMs * 2, 60_000);
            }
        };
        const onVisibilityChange = () => {
            window.clearTimeout(timer);
            if (!document.hidden) void load();
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        void load();
        return () => {
            cancelled = true;
            controller.abort();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [branchId, docId]);

    if (error) return <main className="authPage"><section className="authPanel"><h1>Document unavailable</h1><p className="notice error">{error}</p><a href="/">Return to sign in</a></section></main>;
    if (!snapshot) return <LoadingScreen />;
    return <PublicNoteViewer snapshot={snapshot} refreshDelayed={refreshDelayed} onBack={() => window.location.assign('/')} />;
}

function PublicLinkError() {
    return <main className="authPage"><section className="authPanel"><h1>Incomplete public link</h1><p className="notice error">A document and branch are required.</p><a href="/">Return to sign in</a></section></main>;
}

async function parsePublicSnapshot(input: unknown, docId: string, branchId: string, signal: AbortSignal): Promise<PublicSnapshotView | null> {
    if (!isRecord(input) || input.version !== 1 || typeof input.revision !== 'string' || typeof input.generatedAt !== 'string') return null;
    if (!isRecord(input.document) || input.document.docId !== docId || input.document.appId !== authenticatedNotesApp.id ||
        input.document.schemaVersion !== authenticatedNotesApp.schemaVersion ||
        input.document.schemaFingerprintHash !== authenticatedNotesSchemaFingerprintHash || typeof input.document.title !== 'string') return null;
    if (!isRecord(input.branch) || input.branch.branchId !== branchId || typeof input.branch.name !== 'string') return null;
    const serialized = validateSerializableCrdtDocument(input.snapshot, authenticatedNotesApp);
    if (!serialized) return null;
    const hydrated = hydrateCrdtDocumentForApp(serialized, authenticatedNotesApp);
    if (!Array.isArray(input.artifacts)) return null;
    const artifacts = await Promise.all((input.artifacts as ArtifactManifestEntry[]).map(async entry => {
        if (!isArtifactManifestEntry(entry)) throw new Error('The public artifact manifest is invalid.');
        const response = await fetch(publicArtifactPath(docId, entry), {credentials: 'omit', signal});
        if (!response.ok) throw new Error('A public document artifact is unavailable.');
        return response.json();
    }));
    if (validateSerializedArtifacts(artifacts) === null) return null;
    return {
        revision: input.revision,
        generatedAt: input.generatedAt,
        title: input.document.title,
        branchName: input.branch.name,
        text: hydrated.state,
    };
}

function publicSnapshotPath(docId: string, branchId: string) {
    return `/api/public/documents/${encodeURIComponent(docId)}/branches/${encodeURIComponent(branchId)}/snapshot`;
}

function publicArtifactPath(docId: string, artifact: ArtifactManifestEntry) {
    return `/api/public/documents/${encodeURIComponent(docId)}/artifacts/${encodeURIComponent(artifact.id)}/${encodeURIComponent(artifact.fingerprintHash)}`;
}

function isArtifactManifestEntry(input: unknown): input is ArtifactManifestEntry {
    return isRecord(input) && typeof input.id === 'string' && typeof input.kind === 'string' &&
        typeof input.version === 'number' && typeof input.fingerprintHash === 'string';
}

function isRecord(input: unknown): input is Record<string, any> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function FreshAuthDialog({
    email,
    action,
    onCancel,
    onComplete,
}: {
    email: string;
    action: FreshAction;
    onCancel(): void;
    onComplete(): void | Promise<void>;
}) {
    const [notice, setNotice] = useState<Notice>(null);
    const [pending, setPending] = useState(false);

    async function usePasskey() {
        setPending(true);
        const result = await authClient.signIn.passkey();
        setPending(false);
        if (result.error) {
            setNotice({tone: 'error', message: result.error.message ?? 'Passkey verification failed.'});
            return;
        }
        await onComplete();
    }

    async function useMagicLink() {
        setPending(true);
        window.sessionStorage.setItem('umkehr:fresh-action', JSON.stringify(action));
        const result = await authClient.signIn.magicLink({
            email,
            name: email,
            callbackURL: '/?reauth=1',
        });
        setPending(false);
        if (result.error) {
            window.sessionStorage.removeItem('umkehr:fresh-action');
            setNotice({tone: 'error', message: result.error.message ?? 'Unable to send a sign-in link.'});
            return;
        }
        setNotice({tone: 'success', message: 'Check your email to continue.'});
    }

    return (
        <div className="modalBackdrop" role="presentation">
            <section className="modal" role="dialog" aria-modal="true" aria-labelledby="fresh-auth-title">
                <h2 id="fresh-auth-title">Confirm it is you</h2>
                <p>This action requires a recent sign-in.</p>
                <div className="buttonRow">
                    <button className="primaryButton" type="button" disabled={pending} onClick={usePasskey}>
                        <KeyRound aria-hidden="true" /> Use passkey
                    </button>
                    <button className="secondaryButton" type="button" disabled={pending} onClick={useMagicLink}>
                        <Mail aria-hidden="true" /> Email link
                    </button>
                </div>
                <button className="textButton" type="button" onClick={onCancel}>Cancel</button>
                <NoticeView notice={notice} />
            </section>
        </div>
    );
}

function NoticeView({notice}: {notice: Notice}) {
    if (!notice) return null;
    return <p className={`notice ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.message}</p>;
}

async function apiFetch(path: string, init?: RequestInit) {
    return fetch(path, {...init, credentials: 'include'});
}

async function responseError(response: Response) {
    return (await readApiError(response)).message;
}

async function readApiError(response: Response) {
    const body = await response.json().catch(() => null);
    if (body && typeof body === 'object' && 'error' in body) {
        const error = (body as {error?: {code?: string; message?: string}}).error;
        if (error?.message) return {code: error.code ?? 'request-failed', message: error.message};
    }
    return {code: 'request-failed', message: response.statusText || 'Request failed.'};
}
