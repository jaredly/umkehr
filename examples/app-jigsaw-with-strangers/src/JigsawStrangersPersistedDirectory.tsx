import {useCallback, useEffect, useMemo, useState, type FormEvent} from 'react';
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
}: {
    setRoute(route: JigsawStrangersRoute): void;
    onOwnerChange(loggedIn: boolean): void;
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

    if (state.kind === 'loading') {
        return (
            <section className="jigsawStrangersHomeSection">
                <h2>Persisted games</h2>
                <p role="status">Checking owner session...</p>
            </section>
        );
    }

    if (state.kind === 'anonymous' || (state.kind === 'error' && !state.owner)) {
        return (
            <PersistedLogin
                client={client}
                error={state.kind === 'error' ? state.message : null}
                onLogin={load}
            />
        );
    }

    const owner = state.owner!;
    const games = state.games ?? [];
    const remaining = state.remaining ?? 0;
    return (
        <section className="jigsawStrangersHomeSection" aria-labelledby="persisted-games-title">
            <div className="jigsawStrangersSectionHeader">
                <div>
                    <h2 id="persisted-games-title">Persisted games</h2>
                    <small>
                        {owner.username} - {remaining} slots available
                    </small>
                </div>
                <button
                    type="button"
                    className="jigsawStrangersTextButton"
                    onClick={() => void client.logout().then(load)}
                >
                    Log out
                </button>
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
                                                        {invite.revokedAt ? 'Revoked' : 'Active'} -
                                                        created {formatTime(invite.createdAt)}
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
    );
}

function PersistedLogin({
    client,
    error,
    onLogin,
}: {
    client: PersistedGameClient;
    error: string | null;
    onLogin(): Promise<void>;
}) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [loginError, setLoginError] = useState<string | null>(null);
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setLoginError(null);
        try {
            await client.login(username, password);
            setPassword('');
            await onLogin();
        } catch (cause) {
            setLoginError(errorMessage(cause));
        } finally {
            setBusy(false);
        }
    };
    return (
        <section className="jigsawStrangersHomeSection" aria-labelledby="persisted-login-title">
            <div className="jigsawStrangersSectionHeader">
                <h2 id="persisted-login-title">Persisted games</h2>
            </div>
            <form className="jigsawStrangersInlineLogin" onSubmit={submit}>
                <label>
                    <span>Username</span>
                    <input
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
                <button type="submit" disabled={busy || !username || !password}>
                    {busy ? 'Logging in...' : 'Log in'}
                </button>
            </form>
            {loginError ? (
                <p className="jigsawStrangersFormError" role="alert">
                    {loginError}
                </p>
            ) : null}
            {error && !loginError ? (
                <p className="jigsawStrangersFormStatus" role="status">
                    Persisted games are currently unavailable.
                </p>
            ) : null}
        </section>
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
