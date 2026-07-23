import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type FormEvent,
} from 'react';
import {privateJigsawSessionFromRemoteSnapshot} from './meshSession';
import {deleteJigsawGame, saveJigsawGameSession} from './privateGamePersistence';
import {
    PersistedGameClient,
    type PersistedGameSummary,
    type PersistedInviteSummary,
    type PersistedOwner,
} from './persistedGameClient';
import {
    clearPersistedGameLocalState,
    savePersistedSnapshot,
    storePersistedCapability,
} from './persistedLocalState';
import type {JigsawStrangersRoute} from './types';

type DirectoryState =
    | {kind: 'loading'}
    | {kind: 'anonymous'}
    | {kind: 'ready'; owner: PersistedOwner; games: PersistedGameSummary[]; remaining: number}
    | {
          kind: 'error';
          message: string;
          owner?: PersistedOwner;
          games?: PersistedGameSummary[];
          remaining?: number;
      };

export function JigsawStrangersPersistedDirectory({
    setRoute,
    onOwnerChange,
    accountOpen,
    onAccountClose,
}: {
    setRoute(route: JigsawStrangersRoute): void;
    onOwnerChange(loggedIn: boolean): void;
    accountOpen: boolean;
    onAccountClose(): void;
}) {
    const client = useMemo(() => new PersistedGameClient(), []);
    const [state, setState] = useState<DirectoryState>({kind: 'loading'});
    const [busyGameId, setBusyGameId] = useState<string | null>(null);
    const [managedGameId, setManagedGameId] = useState<string | null>(null);
    const [invites, setInvites] = useState<PersistedInviteSummary[]>([]);

    const load = useCallback(async () => {
        const session = await client.session();
        onOwnerChange(Boolean(session.user));
        if (!session.user) {
            setState({kind: 'anonymous'});
            return;
        }
        const directory = await client.listGames();
        setState({
            kind: 'ready',
            owner: session.user,
            games: directory.games,
            remaining: directory.remaining,
        });
    }, [client, onOwnerChange]);

    useEffect(() => {
        void load().catch((error) => setState({kind: 'error', message: errorMessage(error)}));
    }, [load]);

    const retryLoad = async () => {
        setState({kind: 'loading'});
        try {
            await load();
        } catch (error) {
            setState({kind: 'error', message: errorMessage(error)});
            throw error;
        }
    };

    const login = async (username: string, password: string) => {
        await client.login(username, password);
        try {
            await load();
        } catch (error) {
            setState({kind: 'error', message: errorMessage(error)});
            throw error;
        }
    };

    const logout = async () => {
        await client.logout();
        await load();
    };

    const open = async (game: PersistedGameSummary) => {
        setBusyGameId(game.gameId);
        try {
            const remote = await client.loadGame(game.gameId);
            const session = privateJigsawSessionFromRemoteSnapshot({
                gameId: game.gameId,
                document: remote.document,
                artifacts: remote.artifacts,
                transport: 'persisted',
            });
            session.title = game.title;
            await Promise.all([
                saveJigsawGameSession(session),
                savePersistedSnapshot(client.baseUrl, game.gameId, remote.document),
            ]);
            setRoute({kind: 'playing', session, source: 'resumed-persisted'});
        } catch (error) {
            setState(withDirectoryError(state, errorMessage(error)));
            setBusyGameId(null);
        }
    };

    const copyInvite = async (gameId: string) => {
        setBusyGameId(gameId);
        try {
            const {invite} = await client.createInvite(gameId);
            await storePersistedCapability(client.baseUrl, gameId, invite.token);
            const url = client.inviteUrl(window.location.href, gameId, invite.token);
            await navigator.clipboard.writeText(url);
            if (managedGameId === gameId) setInvites((current) => [invite, ...current]);
        } catch (error) {
            setState(withDirectoryError(state, errorMessage(error)));
        } finally {
            setBusyGameId(null);
        }
    };

    const manageInvites = async (gameId: string) => {
        if (managedGameId === gameId) {
            setManagedGameId(null);
            setInvites([]);
            return;
        }
        setBusyGameId(gameId);
        try {
            const response = await client.listInvites(gameId);
            setInvites(response.invites);
            setManagedGameId(gameId);
        } catch (error) {
            setState(withDirectoryError(state, errorMessage(error)));
        } finally {
            setBusyGameId(null);
        }
    };

    const revokeInvite = async (gameId: string, invite: PersistedInviteSummary) => {
        if (!window.confirm('Revoke this invite and disconnect anyone using it?')) return;
        setBusyGameId(gameId);
        try {
            await client.revokeInvite(gameId, invite.inviteId);
            const revokedAt = new Date().toISOString();
            setInvites((current) =>
                current.map((item) =>
                    item.inviteId === invite.inviteId ? {...item, revokedAt} : item,
                ),
            );
        } catch (error) {
            setState(withDirectoryError(state, errorMessage(error)));
        } finally {
            setBusyGameId(null);
        }
    };

    const remove = async (gameId: string) => {
        if (!window.confirm('Delete this persisted game for everyone?')) return;
        setBusyGameId(gameId);
        try {
            await client.deleteGame(gameId);
            await Promise.all([
                clearPersistedGameLocalState(client.baseUrl, gameId),
                deleteJigsawGame(gameId),
            ]);
            await load();
        } catch (error) {
            setState(withDirectoryError(state, errorMessage(error)));
        } finally {
            setBusyGameId(null);
        }
    };

    const owner = state.kind === 'ready' || state.kind === 'error' ? state.owner : undefined;
    const games = state.kind === 'ready' || state.kind === 'error' ? (state.games ?? []) : [];
    const remaining =
        state.kind === 'ready' || state.kind === 'error' ? (state.remaining ?? 0) : 0;
    return (
        <>
            {owner ? (
                <section
                    className="jigsawStrangersHomeSection"
                    aria-labelledby="persisted-games-title"
                >
                    <div className="jigsawStrangersSectionHeader">
                        <div>
                            <h2 id="persisted-games-title">Persisted games</h2>
                            <small>
                                {owner.username} - {remaining} slots available
                            </small>
                        </div>
                    </div>
                    {state.kind === 'error' ? (
                        <p className="jigsawStrangersFormError" role="alert">
                            {state.message}
                        </p>
                    ) : null}
                    {!games.length ? (
                        <div className="jigsawStrangersEmptyState">No persisted games yet.</div>
                    ) : (
                        <ul className="jigsawStrangersSavedList" aria-label="Persisted games">
                            {games.map((game) => (
                                <li className="jigsawStrangersSavedGame" key={game.gameId}>
                                    <div className="jigsawStrangersSavedGameMain">
                                        <h2>{game.title}</h2>
                                        <p>
                                            {game.state === 'creating'
                                                ? 'Creation needs to finish'
                                                : `Updated ${formatTime(game.updatedAt)}`}
                                        </p>
                                    </div>
                                    <div className="jigsawStrangersSavedActions">
                                        <button
                                            type="button"
                                            disabled={busyGameId !== null || game.state !== 'ready'}
                                            onClick={() => void open(game)}
                                        >
                                            Open
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyGameId !== null || game.state !== 'ready'}
                                            onClick={() => void copyInvite(game.gameId)}
                                        >
                                            Copy server invite
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyGameId !== null || game.state !== 'ready'}
                                            aria-expanded={managedGameId === game.gameId}
                                            onClick={() => void manageInvites(game.gameId)}
                                        >
                                            Manage invites
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyGameId !== null}
                                            onClick={() => void remove(game.gameId)}
                                        >
                                            Delete
                                        </button>
                                    </div>
                                    {managedGameId === game.gameId ? (
                                        <div className="jigsawStrangersInviteManager">
                                            <div className="jigsawStrangersSectionHeader">
                                                <h3>Server invites</h3>
                                                <button
                                                    type="button"
                                                    disabled={busyGameId !== null}
                                                    onClick={() => void copyInvite(game.gameId)}
                                                >
                                                    Mint and copy
                                                </button>
                                            </div>
                                            {!invites.length ? (
                                                <p>No invites have been minted.</p>
                                            ) : (
                                                <ul aria-label={`Invites for ${game.title}`}>
                                                    {invites.map((invite) => (
                                                        <li key={invite.inviteId}>
                                                            <span>
                                                                {invite.revokedAt
                                                                    ? 'Revoked'
                                                                    : 'Active'}{' '}
                                                                - created{' '}
                                                                {formatTime(invite.createdAt)}
                                                            </span>
                                                            {!invite.revokedAt ? (
                                                                <button
                                                                    type="button"
                                                                    disabled={busyGameId !== null}
                                                                    onClick={() =>
                                                                        void revokeInvite(
                                                                            game.gameId,
                                                                            invite,
                                                                        )
                                                                    }
                                                                >
                                                                    Revoke
                                                                </button>
                                                            ) : null}
                                                        </li>
                                                    ))}
                                                </ul>
                                            )}
                                        </div>
                                    ) : null}
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            ) : null}
            <PersistedAccountModal
                open={accountOpen}
                state={state}
                onClose={onAccountClose}
                onLogin={login}
                onLogout={logout}
                onRetry={retryLoad}
            />
        </>
    );
}

function PersistedAccountModal({
    open,
    state,
    onClose,
    onLogin,
    onLogout,
    onRetry,
}: {
    open: boolean;
    state: DirectoryState;
    onClose(): void;
    onLogin(username: string, password: string): Promise<void>;
    onLogout(): Promise<void>;
    onRetry(): Promise<void>;
}) {
    const titleId = useId();
    const dialogRef = useRef<HTMLElement | null>(null);
    const usernameRef = useRef<HTMLInputElement | null>(null);
    const closeRef = useRef<HTMLButtonElement | null>(null);
    const actionRef = useRef<HTMLButtonElement | null>(null);
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [busyAction, setBusyAction] = useState<'login' | 'logout' | 'retry' | null>(null);
    const [accountError, setAccountError] = useState<string | null>(null);
    const busy = busyAction !== null;
    const owner = state.kind === 'ready' || state.kind === 'error' ? state.owner : undefined;
    const mode = state.kind === 'loading'
        ? 'loading'
        : state.kind === 'anonymous'
          ? 'anonymous'
          : owner
            ? 'authenticated'
            : 'unavailable';

    const close = () => {
        if (busy) return;
        setPassword('');
        setAccountError(null);
        onClose();
    };

    useEffect(() => {
        if (!open) return;
        const focusTarget =
            mode === 'anonymous' ? usernameRef.current : actionRef.current ?? closeRef.current;
        focusTarget?.focus();
    }, [mode, open]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            const dialog = dialogRef.current;
            if (!dialog) return;
            const focusable = Array.from(
                dialog.querySelectorAll<HTMLElement>(
                    'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
                ),
            );
            if (focusable.length === 0) {
                event.preventDefault();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            } else if (!dialog.contains(document.activeElement)) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [busy, mode, open]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || !username || !password) return;
        setBusyAction('login');
        setAccountError(null);
        try {
            await onLogin(username, password);
            setPassword('');
            onClose();
        } catch (cause) {
            setAccountError(errorMessage(cause));
        } finally {
            setBusyAction(null);
        }
    };

    const logout = async () => {
        if (busy) return;
        setBusyAction('logout');
        setAccountError(null);
        try {
            await onLogout();
            setPassword('');
            onClose();
        } catch (cause) {
            setAccountError(errorMessage(cause));
        } finally {
            setBusyAction(null);
        }
    };

    const retry = async () => {
        if (busy) return;
        setBusyAction('retry');
        setAccountError(null);
        try {
            await onRetry();
        } catch (cause) {
            setAccountError(errorMessage(cause));
        } finally {
            setBusyAction(null);
        }
    };

    if (!open) return null;

    return (
        <div className="jigsawStrangersModalOverlay" onMouseDown={close}>
            <section
                ref={dialogRef}
                className="jigsawStrangersAccountModal"
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <header className="jigsawStrangersModalHeader">
                    <h2 id={titleId}>{mode === 'anonymous' ? 'Log in' : 'Account'}</h2>
                    <button
                        ref={closeRef}
                        type="button"
                        className="jigsawStrangersTextButton"
                        disabled={busy}
                        onClick={close}
                    >
                        Close
                    </button>
                </header>
                <div className="jigsawStrangersAccountModalBody">
                    {mode === 'loading' ? (
                        <p className="jigsawStrangersFormStatus" role="status">
                            Checking account...
                        </p>
                    ) : null}
                    {mode === 'anonymous' ? (
                        <form className="jigsawStrangersAccountForm" onSubmit={submit}>
                            <label>
                                <span>Username</span>
                                <input
                                    ref={usernameRef}
                                    autoComplete="username"
                                    value={username}
                                    disabled={busy}
                                    onChange={(event) => setUsername(event.currentTarget.value)}
                                />
                            </label>
                            <label>
                                <span>Password</span>
                                <input
                                    type="password"
                                    autoComplete="current-password"
                                    value={password}
                                    disabled={busy}
                                    onChange={(event) => setPassword(event.currentTarget.value)}
                                />
                            </label>
                            <button
                                ref={actionRef}
                                type="submit"
                                disabled={busy || !username || !password}
                            >
                                {busyAction === 'login' ? 'Logging in...' : 'Log in'}
                            </button>
                        </form>
                    ) : null}
                    {mode === 'authenticated' ? (
                        <>
                            <p className="jigsawStrangersAccountIdentity">
                                Logged in as <strong>{owner?.username}</strong>
                            </p>
                            <button
                                ref={actionRef}
                                type="button"
                                disabled={busy}
                                onClick={() => void logout()}
                            >
                                {busyAction === 'logout' ? 'Logging out...' : 'Log out'}
                            </button>
                        </>
                    ) : null}
                    {mode === 'unavailable' ? (
                        <>
                            <p>Persisted games are currently unavailable.</p>
                            <button
                                ref={actionRef}
                                type="button"
                                disabled={busy}
                                onClick={() => void retry()}
                            >
                                {busyAction === 'retry' ? 'Retrying...' : 'Retry'}
                            </button>
                        </>
                    ) : null}
                    {state.kind === 'error' ? (
                        <p className="jigsawStrangersFormError" role="alert">
                            {state.message}
                        </p>
                    ) : null}
                    {accountError &&
                    accountError !== (state.kind === 'error' ? state.message : null) ? (
                        <p className="jigsawStrangersFormError" role="alert">
                            {accountError}
                        </p>
                    ) : null}
                </div>
            </section>
        </div>
    );
}

function withDirectoryError(state: DirectoryState, message: string): DirectoryState {
    return state.kind === 'ready' || (state.kind === 'error' && state.owner)
        ? {
              kind: 'error',
              message,
              owner: state.owner,
              games: state.games ?? [],
              remaining: state.remaining ?? 0,
          }
        : {kind: 'error', message};
}

function formatTime(input: string) {
    return new Date(input).toLocaleString();
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Persisted game request failed.';
}
