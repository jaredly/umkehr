import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import type {CSSProperties} from 'react';
import type {EphemeralRecord} from '@umkehr/react-crdt';
import type {Coord, JigsawEphemeralData, JigsawState} from '@umkehr/react-jigsaw-app';
import type {CrdtEditorContext} from '@umkehr/react-crdt-app';
import {
    ageSocialState,
    applyMeshConnectionPresence,
    applySocialMessage,
    clearSocialUnread,
    createJigsawSocialState,
    type JigsawSocialState,
} from './socialState';
import {
    createSocialEphemeralMessage,
    createSocialCursorId,
    createSocialEventId,
    defaultSocialProfile,
    parseSocialEphemeralMessage,
    sanitizeChatText,
    sanitizeSocialName,
} from './socialProtocol';
import {loadLocalSocialProfile, saveLocalSocialProfile} from './socialPersistence';
import {
    jigsawStrangersSocialKind,
    type JigsawSocialChatMessage,
    type JigsawSocialCursorMessage,
    type JigsawSocialMessage,
    type JigsawSocialProfile,
} from './socialTypes';

type SocialLayer = {
    state: JigsawSocialState;
    localProfile: JigsawSocialProfile;
    chatOpen: boolean;
    setChatOpen(open: boolean): void;
    updateLocalName(name: string): void;
    sendChat(text: string): void;
    sendCursor(event: Omit<JigsawSocialCursorMessage, 'kind' | 'id' | 'actor' | 'sentAt'>): void;
};

export function useJigsawStrangersSocialLayer({
    editor,
    localActor,
    connections = [],
    knownPeers = [],
    enabled,
}: {
    editor: CrdtEditorContext<JigsawState, 'type', JigsawEphemeralData>;
    localActor: string;
    connections?: readonly {actor?: string; open: boolean}[];
    knownPeers?: readonly {actor?: string}[];
    enabled: boolean;
}): SocialLayer {
    const [localProfile, setLocalProfile] = useState(() => loadLocalSocialProfile(localActor));
    const [chatOpen, setChatOpenState] = useState(false);
    const chatOpenRef = useRef(chatOpen);
    const [state, setState] = useState<JigsawSocialState>(() =>
        createJigsawSocialState(localProfile),
    );
    const records = editor.useEphemeral({kinds: [jigsawStrangersSocialKind]});
    const meshPeers = useMemo(
        () => [
            ...knownPeers.map((peer) => ({actor: peer.actor, open: false})),
            ...connections.map((connection) => ({actor: connection.actor, open: connection.open})),
        ],
        [connections, knownPeers],
    );

    useEffect(() => {
        chatOpenRef.current = chatOpen;
        if (chatOpen) setState(clearSocialUnread);
    }, [chatOpen]);

    useEffect(() => {
        setLocalProfile((current) => {
            if (current.actor === localActor) return current;
            return loadLocalSocialProfile(localActor);
        });
    }, [localActor]);

    const publish = useCallback(
        (message: JigsawSocialMessage) => {
            setState((current) =>
                applySocialMessage(current, message, {
                    localActor,
                    chatOpen: chatOpenRef.current,
                }),
            );
            editor.publishEphemeral([createSocialEphemeralMessage(message)]);
        },
        [editor, localActor],
    );

    const publishProfile = useCallback(
        (profile: JigsawSocialProfile) => {
            publish({
                kind: 'profile',
                id: createSocialEventId(localActor),
                actor: localActor,
                sentAt: new Date().toISOString(),
                name: profile.name,
                color: profile.color,
            });
        },
        [localActor, publish],
    );

    useEffect(() => {
        setState((current) => {
            const next = createJigsawSocialState(localProfile);
            return {
                ...current,
                actors: {
                    ...current.actors,
                    [localProfile.actor]: next.actors[localProfile.actor],
                },
            };
        });
        if (enabled) publishProfile(localProfile);
    }, [enabled, localProfile, publishProfile]);

    useEffect(() => {
        if (!enabled) return;
        const sendPresence = (status: 'active' | 'idle') => {
            publish({
                kind: 'presence',
                id: createSocialEventId(localActor),
                actor: localActor,
                sentAt: new Date().toISOString(),
                status,
            });
        };
        sendPresence(document.visibilityState === 'hidden' ? 'idle' : 'active');
        const interval = setInterval(() => {
            sendPresence(document.visibilityState === 'hidden' ? 'idle' : 'active');
        }, 25_000);
        const onVisibilityChange = () => {
            sendPresence(document.visibilityState === 'hidden' ? 'idle' : 'active');
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [enabled, localActor, publish]);

    useEffect(() => {
        const interval = setInterval(() => {
            setState((current) => ageSocialState(current));
        }, 5_000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        const messages = socialMessagesFromRecords(records);
        if (!messages.length) return;
        setState((current) => {
            let next = current;
            for (const message of messages) {
                next = applySocialMessage(next, message, {
                    localActor,
                    chatOpen: chatOpenRef.current,
                });
            }
            return ageSocialState(next);
        });
    }, [localActor, records]);

    useEffect(() => {
        if (!enabled) return;
        setState((current) => applyMeshConnectionPresence(current, meshPeers, {localActor}));
    }, [enabled, localActor, meshPeers]);

    const setChatOpen = useCallback((open: boolean) => {
        setChatOpenState(open);
    }, []);

    const updateLocalName = useCallback(
        (name: string) => {
            const next = {...localProfile, name: sanitizeSocialName(name)};
            setLocalProfile(next);
            saveLocalSocialProfile(next);
            publishProfile(next);
        },
        [localProfile, publishProfile],
    );

    const sendChat = useCallback(
        (text: string) => {
            const clean = sanitizeChatText(text).trim();
            if (!clean) return;
            publish({
                kind: 'chat',
                id: createSocialEventId(localActor),
                actor: localActor,
                sentAt: new Date().toISOString(),
                text: clean,
            });
        },
        [localActor, publish],
    );

    const sendCursor = useCallback(
        (event: Omit<JigsawSocialCursorMessage, 'kind' | 'id' | 'actor' | 'sentAt'>) => {
            if (!enabled) return;
            const now = Date.now();
            const message: JigsawSocialCursorMessage = {
                kind: 'cursor',
                id: createSocialCursorId(localActor),
                actor: localActor,
                sentAt: new Date(now).toISOString(),
                ...event,
            };
            editor.publishEphemeral([createSocialEphemeralMessage(message)]);
        },
        [editor, enabled, localActor],
    );

    return {
        state,
        localProfile,
        chatOpen,
        setChatOpen,
        updateLocalName,
        sendChat,
        sendCursor,
    };
}

export function JigsawStrangersPresence({
    state,
    localActor,
    localProfile,
    updateLocalName,
}: {
    state: JigsawSocialState;
    localActor: string;
    localProfile: JigsawSocialProfile;
    updateLocalName(name: string): void;
}) {
    const [open, setOpen] = useState(false);
    const actors = useMemo(
        () =>
            Object.values(state.actors).sort((left, right) =>
                left.profile.name.localeCompare(right.profile.name),
            ),
        [state.actors],
    );
    const activeCount = actors.filter((actor) => actor.status !== 'offline').length;

    return (
        <div className="jigsawStrangersPresence">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((current) => !current)}
            >
                Players {activeCount}
            </button>
            {open ? (
                <div className="jigsawStrangersPresencePanel">
                    <label>
                        <span>Your name</span>
                        <input
                            value={localProfile.name}
                            onChange={(event) => updateLocalName(event.currentTarget.value)}
                        />
                    </label>
                    <ul>
                        {actors.map((actor) => (
                            <li key={actor.actor}>
                                <span
                                    className="jigsawStrangersSwatch"
                                    style={{background: actor.profile.color}}
                                />
                                <span>
                                    {actor.profile.name}
                                    {actor.actor === localActor ? ' (you)' : ''}
                                </span>
                                <small>{actor.status}</small>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

export function JigsawStrangersChat({
    state,
    localActor,
    open,
    setOpen,
    sendChat,
}: {
    state: JigsawSocialState;
    localActor: string;
    open: boolean;
    setOpen(open: boolean): void;
    sendChat(text: string): void;
}) {
    const [draft, setDraft] = useState('');

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const clean = draft.trim();
        if (!clean) return;
        sendChat(clean);
        setDraft('');
    };

    return (
        <>
            <button type="button" onClick={() => setOpen(!open)}>
                Chat{state.unreadCount > 0 ? ` ${state.unreadCount}` : ''}
            </button>
            {open ? (
                <aside className="jigsawStrangersChat" aria-label="Chat">
                    <div className="jigsawStrangersChatHeader">
                        <strong>Chat</strong>
                        <button type="button" onClick={() => setOpen(false)}>
                            Close
                        </button>
                    </div>
                    <ol className="jigsawStrangersChatMessages">
                        {state.chats.length === 0 ? (
                            <li className="jigsawStrangersChatEmpty">No messages yet.</li>
                        ) : (
                            state.chats.map((message) => {
                                const actor = state.actors[message.actor];
                                return (
                                    <li
                                        key={message.id}
                                        className={
                                            message.actor === localActor ? 'local' : undefined
                                        }
                                    >
                                        <span
                                            className="jigsawStrangersSwatch"
                                            style={{background: actor?.profile.color ?? '#475569'}}
                                        />
                                        <div>
                                            <strong>{actor?.profile.name ?? 'Player'}</strong>
                                            <p>{message.text}</p>
                                        </div>
                                    </li>
                                );
                            })
                        )}
                    </ol>
                    <form className="jigsawStrangersChatForm" onSubmit={submit}>
                        <input
                            aria-label="Chat message"
                            value={draft}
                            maxLength={500}
                            onChange={(event) => setDraft(event.currentTarget.value)}
                        />
                        <button type="submit">Send</button>
                    </form>
                </aside>
            ) : null}
        </>
    );
}

export function JigsawStrangersCursors({
    state,
    localActor,
    boardToViewport,
    subBoardToViewport,
    viewportSize,
}: {
    state: JigsawSocialState;
    localActor: string;
    boardToViewport(point: Coord): Coord;
    subBoardToViewport(subBoardId: string, point: Coord): Coord | null;
    viewportSize: {width: number; height: number};
}) {
    return (
        <div className="jigsawStrangersCursors" aria-hidden="true">
            {Object.values(state.cursors)
                .filter((cursor) => cursor.actor !== localActor)
                .map((cursor) => {
                    const point = cursor.subBoardId
                        ? subBoardToViewport(cursor.subBoardId, {
                              x: cursor.boardX,
                              y: cursor.boardY,
                          })
                        : boardToViewport({x: cursor.boardX, y: cursor.boardY});
                    if (!point) return null;
                    const actor = state.actors[cursor.actor];
                    const left = clamp(point.x, 0, Math.max(0, viewportSize.width - 96));
                    const top = clamp(point.y, 0, Math.max(0, viewportSize.height - 28));
                    return (
                        <div
                            key={cursor.actor}
                            className="jigsawStrangersCursor"
                            style={
                                {
                                    left,
                                    top,
                                    '--jigsaw-strangers-cursor-color':
                                        actor?.profile.color ?? '#475569',
                                } as CSSProperties
                            }
                        >
                            <span />
                            <strong>{actor?.profile.name ?? 'Player'}</strong>
                        </div>
                    );
                })}
        </div>
    );
}

function socialMessagesFromRecords(records: EphemeralRecord<JigsawEphemeralData>[]) {
    const messages: JigsawSocialMessage[] = [];
    for (const record of records) {
        const parsed = parseSocialEphemeralMessage(record.message);
        if (parsed) messages.push({...parsed, sentAt: record.receivedAt});
    }
    return messages;
}

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}
