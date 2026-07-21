import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {Download, FileText, Globe2, KeyRound, Lock, LogIn, LogOut, Mail, MoreHorizontal, Plus, RefreshCw, Settings, ShieldCheck, Trash2, Upload, UserPlus, UserRound, X} from 'lucide-react';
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
import {
    clearLastAccount,
    createLocalDocument,
    deleteAccountDocuments,
    exportArchive,
    importArchive,
    listLocalDocuments,
    loadLastAccount,
    loadLocalDocument,
    provisioningPayload,
    requestPersistentStorage,
    saveLastAccount,
    subscribeLocalDocuments,
    updateLocalDocument,
    type LocalDocumentRecord,
} from './replicaDocuments';
import {downloadRemoteDocument, startNotePolling} from './authenticatedNoteRemote';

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
    useEffect(() => { void requestPersistentStorage(); }, []);
    const params = new URLSearchParams(window.location.search);
    const publicDocId = params.get('doc');
    const publicBranchId = params.get('branch');
    if (publicBranchId) {
        return publicDocId
            ? <PublicDocument docId={publicDocId} branchId={publicBranchId} />
            : <PublicLinkError />;
    }
    if (!session.data && (params.has('signin') || params.has('invite'))) return <SignInScreen />;
    if (!session.data) return <AnonymousWorkspace sessionPending={session.isPending} />;
    if (!session.data.user.profileComplete) {
        return <ProfileSetup onComplete={() => void session.refetch()} />;
    }
    return <AccountWorkspace session={session.data} onSessionChange={() => void session.refetch()} />;
}

function AnonymousWorkspace({sessionPending}: {sessionPending: boolean}) {
    const [activeDocument, setActiveDocument] = useState<LocalDocumentRecord | null>(null);
    const [lastAccount, setLastAccount] = useState<Awaited<ReturnType<typeof loadLastAccount>>>(undefined);

    useEffect(() => {
        void loadLastAccount().then(account => {
            setLastAccount(account);
            const docId = new URLSearchParams(window.location.search).get('doc');
            if (!docId) return;
            void loadLocalDocument(docId).then(document => {
                if (document?.scope.kind === 'anonymous' || document?.scope.userId === account?.userId) setActiveDocument(document);
            });
        });
    }, []);

    function openDocument(document: LocalDocumentRecord) {
        window.history.pushState({}, '', `/?doc=${encodeURIComponent(document.docId)}`);
        setActiveDocument(document);
    }

    if (activeDocument) {
        return <NoteEditor document={activeDocument} userId={activeDocument.scope.kind === 'account' ? lastAccount?.userId : undefined} displayName={lastAccount?.name} onBack={() => {
            window.history.pushState({}, '', '/');
            setActiveDocument(null);
        }} />;
    }

    return (
        <div className="appShell">
            <header className="topBar">
                <div className="productMark"><ShieldCheck aria-hidden="true" /> Umkehr Documents</div>
                <div className="accountIdentity">
                    {lastAccount ? <span>{lastAccount.name} - offline</span> : sessionPending ? <span>Checking account...</span> : <span>Local workspace</span>}
                    <button className="secondaryButton" type="button" onClick={() => window.location.assign('/?signin=1')}>
                        <LogIn aria-hidden="true" /> Sign in
                    </button>
                </div>
            </header>
            <main className="workspace localWorkspace">
                <nav className="sideNav" aria-label="Workspace navigation">
                    <button className="navItem active" type="button"><FileText aria-hidden="true" /> Documents</button>
                </nav>
                <DocumentsPage userId={lastAccount?.userId} displayName={lastAccount?.name} onOpen={openDocument} />
            </main>
        </div>
    );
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
        const originError = localPasskeyOriginError();
        if (originError) {
            setNotice({tone: 'error', message: originError});
            return;
        }
        setPending(true);
        setNotice(null);
        const result = await authClient.signIn.passkey();
        setPending(false);
        if (result.error) {
            setNotice({tone: 'error', message: passkeyErrorMessage(result.error.message)});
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
                {!inviteToken ? <button className="textButton" type="button" onClick={() => window.location.assign('/')}>
                    Continue with local documents
                </button> : null}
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
    const [pendingSignOutDocuments, setPendingSignOutDocuments] = useState<LocalDocumentRecord[] | null>(null);
    const activeDocumentId = useRef<string | undefined>(undefined);
    const polling = useRef<ReturnType<typeof startNotePolling> | null>(null);

    activeDocumentId.current = activeDocument?.docId;

    useEffect(() => {
        const coordinator = startNotePolling({
            userId: session.user.id,
            activeDocumentId: () => activeDocumentId.current,
        });
        polling.current = coordinator;
        return () => {
            if (polling.current === coordinator) polling.current = null;
            coordinator.dispose();
        };
    }, [session.user.id]);

    useEffect(() => {
        void saveLastAccount({userId: session.user.id, name: session.user.name, email: session.user.email});
    }, [session.user.email, session.user.id, session.user.name]);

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
        void loadLocalDocument(docId).then(local => {
            if (local) setActiveDocument(local);
        });
    }, []);

    async function requestSignOut() {
        const accountDocuments = await listLocalDocuments({kind: 'account', userId: session.user.id});
        const pending = accountDocuments.filter(document => document.pendingUpdates.length > 0);
        if (pending.length) {
            setPendingSignOutDocuments(pending);
            return;
        }
        await signOut();
    }

    async function signOut() {
        const result = await authClient.signOut();
        if (result.error) {
            setNotice({tone: 'error', message: result.error.message ?? 'Unable to sign out.'});
            return;
        }
        polling.current?.dispose();
        polling.current = null;
        await deleteAccountDocuments(session.user.id);
        await clearLastAccount();
        window.location.assign('/');
    }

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
                    <button className="iconButton" type="button" title="Sign out" onClick={() => void requestSignOut()}>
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
                {view === 'documents' ? <DocumentsPage userId={session.user.id} displayName={session.user.name} onOpen={openDocument} onShare={setSharingDocument} /> : (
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
            {pendingSignOutDocuments ? (
                <div className="modalBackdrop" role="presentation">
                    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="sign-out-title">
                        <h2 id="sign-out-title">Pending local changes</h2>
                        <p>Signing out deletes cached account documents. Export any pending notes you need before continuing.</p>
                        <div className="signOutList">
                            {pendingSignOutDocuments.map(document => (
                                <div key={document.docId}>
                                    <span>{document.title}</span>
                                    <button className="iconButton" type="button" title={`Export ${document.title}`} onClick={() => downloadDocumentBackup(document)}><Download aria-hidden="true" /></button>
                                </div>
                            ))}
                        </div>
                        <div className="buttonRow">
                            <button className="secondaryButton" type="button" autoFocus onClick={() => setPendingSignOutDocuments(null)}>Cancel</button>
                            <button className="dangerButton" type="button" onClick={() => void signOut()}><LogOut aria-hidden="true" /> Sign out</button>
                        </div>
                    </section>
                </div>
            ) : null}
        </div>
    );
}

function DocumentsPage({
    userId,
    displayName,
    onOpen,
    onShare,
}: {
    userId?: string;
    displayName?: string;
    onOpen(document: EditableDocument): void;
    onShare?(document: DocumentRecord): void;
}) {
    const [localDocuments, setLocalDocuments] = useState<LocalDocumentRecord[]>([]);
    const [remoteDocuments, setRemoteDocuments] = useState<DocumentRecord[]>([]);
    const [title, setTitle] = useState('');
    const [notice, setNotice] = useState<Notice>(null);
    const [busyDocId, setBusyDocId] = useState<string | null>(null);
    const [menuDocId, setMenuDocId] = useState<string | null>(null);
    const [adoptionDismissed, setAdoptionDismissed] = useState(false);
    const suppressAdoptionPrompt = useRef(false);

    const loadLocal = useCallback(async () => {
        const all = await listLocalDocuments();
        setLocalDocuments(all.filter(document => document.scope.kind === 'anonymous' || document.scope.userId === userId));
    }, [userId]);

    const loadRemote = useCallback(async () => {
        if (!userId) return setRemoteDocuments([]);
        const response = await apiFetch('/api/documents');
        if (!response.ok) return;
        const body = (await response.json()) as {documents: DocumentRecord[]};
        setRemoteDocuments(body.documents);
        const remoteById = new Map(body.documents.map(document => [document.docId, document]));
        const accountDocuments = await listLocalDocuments({kind: 'account', userId});
        await Promise.all(accountDocuments.map(async local => {
            const remote = remoteById.get(local.docId);
            if (remote) {
                await updateLocalDocument(local.docId, current => ({
                    ...current,
                    title: remote.title,
                    accessLevel: remote.accessLevel,
                    public: remote.public,
                    lastAuthorizedAt: new Date().toISOString(),
                    error: current.remoteState === 'revoked' ? current.error : undefined,
                }));
            } else if (local.remoteState !== 'local-only' && local.remoteState !== 'provisioning') {
                await updateLocalDocument(local.docId, current => ({
                    ...current,
                    remoteState: 'revoked',
                    error: 'Document access was revoked. Sync is disabled; this local copy is retained.',
                }));
            }
        }));
    }, [userId]);

    useEffect(() => {
        void loadLocal();
        void loadRemote();
        return subscribeLocalDocuments(() => void loadLocal());
    }, [loadLocal, loadRemote]);

    async function createDocument(event: FormEvent) {
        event.preventDefault();
        suppressAdoptionPrompt.current = Boolean(userId);
        const local = await createLocalDocument(title);
        setTitle('');
        if (userId) {
            const adopted = await provision(local);
            suppressAdoptionPrompt.current = false;
            if (adopted) return onOpen(adopted);
        }
        setNotice({tone: 'success', message: 'Document created locally.'});
        onOpen(local);
    }

    async function provision(document: LocalDocumentRecord) {
        if (!userId) return null;
        setBusyDocId(document.docId);
        setNotice(null);
        await updateLocalDocument(document.docId, current => ({...current, remoteState: 'provisioning', error: undefined}));
        const payload = provisioningPayload(document);
        try {
            const response = await apiFetch('/api/documents/import', {
                method: 'POST',
                headers: {'content-type': 'application/json'},
                body: JSON.stringify(payload),
            });
            if (!response.ok) throw new Error(await responseError(response));
            const body = (await response.json()) as {document: DocumentRecord};
            const adopted = await updateLocalDocument(document.docId, current => ({
                ...current,
                scope: {kind: 'account', userId},
                remoteState: 'synced',
                accessLevel: body.document.accessLevel,
                public: body.document.public,
                downloaded: true,
                serverEvents: payload.events,
                pendingUpdates: [],
                lastSeenEventIndex: payload.events.length,
                lastAuthorizedAt: new Date().toISOString(),
                error: undefined,
            }));
            await loadRemote();
            setNotice({tone: 'success', message: `${document.title} was added to your account.`});
            return adopted;
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unable to add document to account.';
            await updateLocalDocument(document.docId, current => ({...current, remoteState: 'sync-error', error: message}));
            setNotice({tone: 'error', message});
            return null;
        } finally {
            setBusyDocId(null);
        }
    }

    async function download(document: DocumentRecord, openAfter = false) {
        if (!userId) return;
        setBusyDocId(document.docId);
        setNotice(null);
        try {
            const local = await downloadRemoteDocument(document, userId, displayName || 'Editor');
            setNotice({tone: 'success', message: `${document.title} is available offline.`});
            if (openAfter) onOpen(local);
        } catch (error) {
            setNotice({tone: 'error', message: error instanceof Error ? error.message : 'Unable to download document.'});
        } finally {
            setBusyDocId(null);
        }
    }

    function downloadBackup(document: LocalDocumentRecord) {
        setMenuDocId(null);
        downloadDocumentBackup(document);
    }

    function chooseImport() {
        const input = window.document.createElement('input');
        input.type = 'file';
        input.accept = '.json,.umkehr-note.json,application/json';
        input.onchange = () => void (async () => {
            const file = input.files?.[0];
            if (!file) return;
            try {
                const parsed = JSON.parse(await file.text());
                await importArchive(parsed);
                setNotice({tone: 'success', message: 'Document backup imported.'});
            } catch (error) {
                const message = error instanceof Error ? error.message : 'Unable to import document.';
                if (message.includes('already exists') && window.confirm(`${message} Replace the local copy?`)) {
                    await importArchive(JSON.parse(await file.text()), true);
                    setNotice({tone: 'success', message: 'Local document replaced from backup.'});
                } else setNotice({tone: 'error', message});
            }
        })();
        input.click();
    }

    const localIds = new Set(localDocuments.map(document => document.docId));
    const remoteOnly = remoteDocuments.filter(document => !localIds.has(document.docId));
    const localOnlyDocuments = localDocuments.filter(document => document.scope.kind === 'anonymous');
    const accountLocalDocuments = localDocuments.filter(document => document.scope.kind === 'account');
    const anonymousDocuments = userId ? localOnlyDocuments : [];

    function localDocumentRow(document: LocalDocumentRecord) {
        const remote = remoteDocuments.find(item => item.docId === document.docId);
        const isLocalOnly = document.scope.kind === 'anonymous';
        const status = isLocalOnly ? 'local only' :
            document.remoteState === 'revoked' ? 'sync disabled' :
            document.pendingUpdates.length ? `${document.pendingUpdates.length} pending` : 'downloaded';
        return (
            <div className="documentRow" key={document.docId}>
                <button className="documentOpen" type="button" onClick={() => onOpen(document)}>
                    <span className="documentIcon"><FileText aria-hidden="true" /></span>
                    <span className="documentDetails">
                        <strong>{document.title}</strong>
                        <small>{status}</small>
                    </span>
                </button>
                <span className="documentAccess">
                    {isLocalOnly ? <><FileText aria-hidden="true" /> Local</> : <>{document.public ? <Globe2 aria-hidden="true" /> : <Lock aria-hidden="true" />}{document.accessLevel}</>}
                </span>
                <span className="documentActions">
                    {userId && isLocalOnly ? (
                        <button className="iconButton" type="button" title="Sync to account" disabled={busyDocId === document.docId} onClick={() => void provision(document)}>
                            {busyDocId === document.docId ? <RefreshCw className="spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                        </button>
                    ) : null}
                    <button className="iconButton" type="button" title="Document actions" aria-haspopup="menu" aria-expanded={menuDocId === document.docId} onClick={() => setMenuDocId(current => current === document.docId ? null : document.docId)}>
                        <MoreHorizontal aria-hidden="true" />
                    </button>
                    {menuDocId === document.docId ? (
                        <div className="documentMenu" role="menu">
                            <button type="button" role="menuitem" onClick={() => downloadBackup(document)}><Download aria-hidden="true" /> Export backup</button>
                        </div>
                    ) : null}
                    {remote && remote.accessLevel === 'admin' && onShare ? (
                        <button className="iconButton" type="button" title="Manage access" onClick={() => onShare(remote)}>
                            <Settings aria-hidden="true" />
                        </button>
                    ) : null}
                </span>
            </div>
        );
    }

    return (
        <section className="settingsPage" aria-labelledby="documents-heading">
            <div className="pageHeading">
                <div>
                    <h1 id="documents-heading">Documents</h1>
                    <p>{userId ? 'Local documents and documents shared with your account.' : 'Documents stored in this browser.'}</p>
                </div>
                <button className="secondaryButton" type="button" onClick={chooseImport}><Upload aria-hidden="true" /> Import</button>
            </div>
            <form className="inlineForm createDocumentForm" onSubmit={createDocument}>
                <label>Document title<input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required /></label>
                <button className="primaryButton" type="submit"><Plus aria-hidden="true" /> Create</button>
            </form>
            <NoticeView notice={notice} />
            {localOnlyDocuments.length ? (
                <section className="documentGroup" aria-labelledby="local-document-list-heading">
                    <h2 id="local-document-list-heading">Local documents</h2>
                    <div className="documentList">{localOnlyDocuments.map(localDocumentRow)}</div>
                </section>
            ) : null}
            {accountLocalDocuments.length || remoteOnly.length ? (
                <section className="documentGroup" aria-labelledby="account-document-list-heading">
                    <h2 id="account-document-list-heading">Account documents</h2>
                    <div className="documentList">
                        {accountLocalDocuments.map(localDocumentRow)}
                        {remoteOnly.map(document => (
                    <div className="documentRow" key={document.docId}>
                        <button className="documentOpen" type="button" disabled={busyDocId === document.docId} onClick={() => void download(document, true)}>
                            <span className="documentIcon"><FileText aria-hidden="true" /></span>
                            <span className="documentDetails"><strong>{document.title}</strong><small>Available online</small></span>
                        </button>
                        <span className="documentAccess">{document.public ? <Globe2 aria-hidden="true" /> : <Lock aria-hidden="true" />}{document.accessLevel}</span>
                        <button className="iconButton" type="button" title="Download for offline use" disabled={busyDocId === document.docId} onClick={() => void download(document)}>
                            {busyDocId === document.docId ? <RefreshCw className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                        </button>
                    </div>
                        ))}
                    </div>
                </section>
            ) : null}
            {localDocuments.length === 0 && remoteOnly.length === 0 ? <div className="documentList"><p className="emptyState">No documents available.</p></div> : null}
            {anonymousDocuments.length && !adoptionDismissed && !suppressAdoptionPrompt.current ? (
                <div className="modalBackdrop" role="presentation">
                    <section className="modal adoptionDialog" role="dialog" aria-modal="true" aria-labelledby="local-documents-heading">
                        <h2 id="local-documents-heading">Sync local documents?</h2>
                        <p>These documents are stored only in this browser. Choose which ones to create in your account.</p>
                        <div className="adoptionList">
                            {anonymousDocuments.map(document => (
                                <div className="adoptionRow" key={document.docId}>
                                    <span><strong>{document.title}</strong><small>Local only</small></span>
                                    <button className="secondaryButton" type="button" disabled={busyDocId === document.docId} onClick={() => void provision(document)}>
                                        {busyDocId === document.docId ? <RefreshCw className="spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                                        {busyDocId === document.docId ? 'Syncing' : 'Sync to account'}
                                    </button>
                                </div>
                            ))}
                        </div>
                        <div className="buttonRow">
                            <button className="secondaryButton" type="button" autoFocus onClick={() => setAdoptionDismissed(true)}>Not now</button>
                        </div>
                    </section>
                </div>
            ) : null}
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

function localPasskeyOriginError() {
    if (window.location.hostname !== '127.0.0.1') return null;
    const localhostUrl = `${window.location.protocol}//localhost:${window.location.port}`;
    return `Passkeys for local development use localhost. Open ${localhostUrl} and try again.`;
}

function passkeyErrorMessage(message?: string) {
    if (message && /cancel|notallowed|not allowed/i.test(message)) {
        return 'No matching passkey was selected. The prompt may have been cancelled, or this site has no enrolled passkey.';
    }
    return message || 'Passkey sign-in failed.';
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
        const originError = localPasskeyOriginError();
        if (originError) {
            setNotice({tone: 'error', message: originError});
            return;
        }
        setPending(true);
        const result = await authClient.signIn.passkey();
        setPending(false);
        if (result.error) {
            setNotice({tone: 'error', message: passkeyErrorMessage(result.error.message)});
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

function downloadDocumentBackup(document: LocalDocumentRecord) {
    const blob = new Blob([exportArchive(document)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const anchor = window.document.createElement('a');
    anchor.href = url;
    anchor.download = `${document.title.replace(/[^a-z0-9_-]+/gi, '-') || 'document'}.umkehr-note.json`;
    anchor.click();
    URL.revokeObjectURL(url);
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
