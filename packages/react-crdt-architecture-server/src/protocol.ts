import {
    createCrdtUpdateValidator,
    hlc,
    type CrdtUpdate,
    type HlcTimestamp,
    type LeafCrdtPluginAny,
} from '@umkehr/crdt';
import type {IJsonSchemaCollection} from 'typia';
import type {Path} from '@umkehr/core';
import type {ServerBranch, ServerBranchEvent} from './types.js';
import type {ServerPresenceSession, ServerPresenceUser} from '@umkehr/react-crdt-presence';
import {parseSessionActor} from './session.js';
import type {EphemeralMessage} from '@umkehr/react-crdt';
import {validateSerializedArtifacts, type SerializedArtifact} from '@umkehr/crdt-app';
import {SERVER_PROTOCOL_VERSION} from '@umkehr/crdt-server-sync';

export {SERVER_PROTOCOL_VERSION};
export const SERVER_PORT = 8787;
const configuredServerHttpUrl = import.meta.env.VITE_UMKEHR_SERVER_HTTP_URL?.trim();
export const SERVER_HTTP_URL = configuredServerHttpUrl || `http://localhost:${SERVER_PORT}`;
export const SERVER_WS_URL = `${SERVER_HTTP_URL.replace(/^http/, 'ws')}/sync`;

export type ClientServerMessage =
    | {
          kind: 'hello';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          appId: string;
          schemaVersion: number;
          schemaFingerprint: string;
          schemaFingerprintHash: string;
      }
    | {
          kind: 'branchSubscribe';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          appId: string;
          branchId: string;
          lastSeenEventIndex: number;
      }
    | {
          kind: 'createBranch';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          sourceBranchId: string;
          forkEventIndex: number;
          branchId?: string;
          name: string;
      }
    | {
          kind: 'renameBranch';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          branchId: string;
          name: string;
      }
    | {
          kind: 'mergeBranch';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          mergeId: string;
          targetBranchId: string;
          sourceBranchId: string;
          sourceThroughEventIndex: number;
      }
    | {
          kind: 'clientUpdate';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          appId: string;
          branchId: string;
          schemaVersion: number;
          schemaFingerprint: string;
          schemaFingerprintHash: string;
          hlcTimestamp: HlcTimestamp;
          update: CrdtUpdate;
      }
    | {
          kind: 'presenceHello';
          version: 4;
          actor: string;
          userId: string;
          nickname: string;
          docId: string;
          branchId: string;
          color: string;
      }
    | {
          kind: 'presenceSelection';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          branchId: string;
          elementId: string | null;
      }
    | {
          kind: 'presenceEvent';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          branchId: string;
          event: EphemeralMessage<unknown>;
      }
    | {
          kind: 'serverMigrationRequest';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          appId: string;
          targetSchemaVersion: number;
          targetSchemaFingerprint: string;
          targetSchemaFingerprintHash: string;
      }
    | {
          kind: 'serverMigrationUpload';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          appId: string;
          sourceSchemaFingerprintHash: string;
          targetSchemaVersion: number;
          targetSchemaFingerprint: string;
          targetSchemaFingerprintHash: string;
          migrationIds: string[];
          migratedAt: string;
          branches: ServerBranch[];
          events: ServerBranchEvent[];
      }
    | {
          kind: 'serverDocumentImport';
          version: 4;
          actor: string;
          userId: string;
          docId: string;
          appId: string;
          schemaVersion: number;
          schemaFingerprint: string;
          schemaFingerprintHash: string;
          importedAt: string;
          importedBy: string;
          replace?: boolean;
          artifacts?: SerializedArtifact[];
          branches: ServerBranch[];
          events: ServerBranchEvent[];
      };

export type ServerClientMessage =
    | {
          kind: 'unknownDocument';
          version: 4;
          docId: string;
      }
    | {
          kind: 'hello';
          version: 4;
          docId: string;
          branches: ServerBranch[];
          artifacts?: SerializedArtifact[];
      }
    | {
          kind: 'branchSnapshot';
          version: 4;
          docId: string;
          branches: ServerBranch[];
          artifacts?: SerializedArtifact[];
      }
    | {
          kind: 'branchUpdate';
          version: 4;
          docId: string;
          branch: ServerBranch;
      }
    | {
          kind: 'branchEvents';
          version: 4;
          docId: string;
          branchId: string;
          events: ServerBranchEvent[];
      }
    | {
          kind: 'ack';
          version: 4;
          docId: string;
          branchId?: string;
          hlcTimestamp?: HlcTimestamp;
          mergeId?: string;
          eventIndex?: number;
          branchIdCreated?: string;
      }
    | {
          kind: 'error';
          version: 4;
          message: string;
      }
    | {
          kind: 'presenceSnapshot';
          version: 4;
          docId: string;
          users: ServerPresenceUser[];
      }
    | {
          kind: 'presenceUpdate';
          version: 4;
          docId: string;
          user: ServerPresenceUser;
      }
    | {
          kind: 'presenceLeave';
          version: 4;
          docId: string;
          actor: string;
          userId: string;
          sessionId: string;
          at: string;
      }
    | {
          kind: 'presenceSelection';
          version: 4;
          docId: string;
          actor: string;
          userId: string;
          sessionId: string;
          branchId: string;
          elementId: string | null;
          at: string;
      }
    | {
          kind: 'presenceEvent';
          version: 4;
          docId: string;
          branchId: string;
          event: EphemeralMessage<unknown>;
      }
    | {
          kind: 'serverMigrationRequired';
          version: 4;
          docId: string;
          sourceSchemaVersion: number;
          sourceSchemaFingerprintHash: string;
          targetSchemaVersion: number;
          targetSchemaFingerprintHash: string;
      }
    | {
          kind: 'waitForMigration';
          version: 4;
          docId: string;
          ownerActor: string;
          targetSchemaVersion: number;
          targetSchemaFingerprintHash: string;
      }
    | {
          kind: 'serverMigrationDump';
          version: 4;
          docId: string;
          appId?: string;
          sourceSchemaVersion: number;
          sourceSchemaFingerprint: string;
          sourceSchemaFingerprintHash: string;
          targetSchemaVersion: number;
          targetSchemaFingerprint: string;
          targetSchemaFingerprintHash: string;
          branches: ServerBranch[];
          events: ServerBranchEvent[];
      }
    | {
          kind: 'serverMigrationComplete' | 'clientMigrationRequired' | 'schemaMismatch';
          version: 4;
          docId: string;
          schemaVersion: number;
          schemaFingerprintHash: string;
      }
    | {
          kind: 'migrationCancelled';
          version: 4;
          docId: string;
          reason: string;
      };

export function parseServerMessage<TState>(
    input: unknown,
    {
        docId,
        schema,
        leafPlugins,
    }: {
        docId: string;
        schema: IJsonSchemaCollection<'3.1', [TState]>;
        leafPlugins?: readonly LeafCrdtPluginAny[];
    },
): ServerClientMessage | null {
    if (!isRecord(input)) return null;
    if (input.version !== SERVER_PROTOCOL_VERSION) return null;

    if (input.kind === 'unknownDocument') {
        if (input.docId !== docId) return null;
        return input as ServerClientMessage;
    }

    if (input.kind === 'hello' || input.kind === 'branchSnapshot') {
        if (input.docId !== docId || !Array.isArray(input.branches)) return null;
        const branches = parseBranches(input.branches);
        if (!branches) return null;
        const artifacts = validateSerializedArtifacts(input.artifacts);
        if (!artifacts) return null;
        return {...input, branches, artifacts} as ServerClientMessage;
    }

    if (input.kind === 'branchUpdate') {
        if (input.docId !== docId) return null;
        const branch = parseBranch(input.branch);
        if (!branch) return null;
        return {...input, branch} as ServerClientMessage;
    }

    if (input.kind === 'ack') {
        if (input.docId !== docId) return null;
        return input as ServerClientMessage;
    }

    if (input.kind === 'branchEvents') {
        if (input.docId !== docId) return null;
        if (typeof input.branchId !== 'string' || input.branchId.length === 0) return null;
        if (!Array.isArray(input.events)) return null;
        const validator = createCrdtUpdateValidator<TState>(schema, {leafPlugins});
        const events: ServerBranchEvent[] = [];
        for (const event of input.events) {
            const parsed = parseBranchEvent(event, input.branchId, validator);
            if (!parsed) return null;
            events.push(parsed);
        }
        return {...input, events} as ServerClientMessage;
    }

    if (input.kind === 'error') {
        if (typeof input.message !== 'string') return null;
        return input as ServerClientMessage;
    }

    if (input.kind === 'serverMigrationRequired') {
        if (input.docId !== docId) return null;
        if (!Number.isSafeInteger(input.sourceSchemaVersion)) return null;
        if (!Number.isSafeInteger(input.targetSchemaVersion)) return null;
        if (typeof input.sourceSchemaFingerprintHash !== 'string') return null;
        if (typeof input.targetSchemaFingerprintHash !== 'string') return null;
        return input as ServerClientMessage;
    }

    if (input.kind === 'waitForMigration') {
        if (input.docId !== docId) return null;
        if (typeof input.ownerActor !== 'string' || input.ownerActor.length === 0) return null;
        if (!Number.isSafeInteger(input.targetSchemaVersion)) return null;
        if (typeof input.targetSchemaFingerprintHash !== 'string') return null;
        return input as ServerClientMessage;
    }

    if (input.kind === 'serverMigrationDump') {
        if (input.docId !== docId) return null;
        if (!Number.isSafeInteger(input.sourceSchemaVersion)) return null;
        if (!Number.isSafeInteger(input.targetSchemaVersion)) return null;
        if (typeof input.sourceSchemaFingerprint !== 'string') return null;
        if (typeof input.sourceSchemaFingerprintHash !== 'string') return null;
        if (typeof input.targetSchemaFingerprint !== 'string') return null;
        if (typeof input.targetSchemaFingerprintHash !== 'string') return null;
        if (!Array.isArray(input.branches) || !Array.isArray(input.events)) return null;
        const branches = parseBranches(input.branches);
        if (!branches) return null;
        return {
            ...input,
            branches,
            events: input.events as ServerBranchEvent[],
        } as ServerClientMessage;
    }

    if (
        input.kind === 'serverMigrationComplete' ||
        input.kind === 'clientMigrationRequired' ||
        input.kind === 'schemaMismatch'
    ) {
        if (input.docId !== docId) return null;
        if (!Number.isSafeInteger(input.schemaVersion)) return null;
        if (typeof input.schemaFingerprintHash !== 'string') return null;
        return input as ServerClientMessage;
    }

    if (input.kind === 'migrationCancelled') {
        if (input.docId !== docId) return null;
        if (typeof input.reason !== 'string') return null;
        return input as ServerClientMessage;
    }

    if (input.kind === 'presenceSnapshot') {
        if (input.docId !== docId) return null;
        if (!Array.isArray(input.users)) return null;
        const users = parsePresenceUsers(input.users);
        if (!users) return null;
        return {...input, users} as ServerClientMessage;
    }

    if (input.kind === 'presenceUpdate') {
        if (input.docId !== docId) return null;
        const user = parsePresenceUser(input.user);
        if (!user) return null;
        return {...input, user} as ServerClientMessage;
    }

    if (input.kind === 'presenceLeave') {
        if (input.docId !== docId) return null;
        if (typeof input.actor !== 'string' || input.actor.length === 0) return null;
        if (typeof input.userId !== 'string' || input.userId.length === 0) return null;
        if (typeof input.sessionId !== 'string' || input.sessionId.length === 0) return null;
        if (typeof input.at !== 'string' || input.at.length === 0) return null;
        const actor = parseSessionActor(input.actor);
        if (!actor || actor.userId !== input.userId || actor.sessionId !== input.sessionId) {
            return null;
        }
        return input as ServerClientMessage;
    }

    if (input.kind === 'presenceSelection') {
        if (input.docId !== docId) return null;
        if (typeof input.actor !== 'string' || input.actor.length === 0) return null;
        if (typeof input.userId !== 'string' || input.userId.length === 0) return null;
        if (typeof input.sessionId !== 'string' || input.sessionId.length === 0) return null;
        if (typeof input.branchId !== 'string' || input.branchId.length === 0) return null;
        if (input.elementId !== null && typeof input.elementId !== 'string') return null;
        if (typeof input.at !== 'string' || input.at.length === 0) return null;
        const actor = parseSessionActor(input.actor);
        if (!actor || actor.userId !== input.userId || actor.sessionId !== input.sessionId) {
            return null;
        }
        return input as ServerClientMessage;
    }

    if (input.kind === 'presenceEvent') {
        if (input.docId !== docId) return null;
        if (typeof input.branchId !== 'string' || input.branchId.length === 0) return null;
        const event = parseEphemeralMessage(input.event);
        if (!event) return null;
        return {...input, event} as ServerClientMessage;
    }

    return null;
}

function parseBranches(input: unknown[]): ServerBranch[] | null {
    const branches: ServerBranch[] = [];
    for (const item of input) {
        const branch = parseBranch(item);
        if (!branch) return null;
        branches.push(branch);
    }
    return branches;
}

function parseBranch(input: unknown): ServerBranch | null {
    if (!isRecord(input)) return null;
    if (typeof input.docId !== 'string' || input.docId.length === 0) return null;
    if (typeof input.branchId !== 'string' || input.branchId.length === 0) return null;
    if (typeof input.name !== 'string' || input.name.length === 0) return null;
    if (!isSafeInteger(input.tipEventIndex)) return null;
    if (typeof input.createdAt !== 'string' || input.createdAt.length === 0) return null;
    if (typeof input.updatedAt !== 'string' || input.updatedAt.length === 0) return null;
    if (input.sourceBranchId !== undefined && typeof input.sourceBranchId !== 'string') {
        return null;
    }
    if (input.forkEventIndex !== undefined && !isSafeInteger(input.forkEventIndex)) return null;
    return input as ServerBranch;
}

function parseBranchEvent<TState>(
    input: unknown,
    branchId: string,
    validator: ReturnType<typeof createCrdtUpdateValidator<TState>>,
): ServerBranchEvent | null {
    if (!isRecord(input)) return null;
    if (input.branchId !== branchId) return null;
    if (!isSafeInteger(input.eventIndex)) return null;
    if (input.kind === 'update') {
        if (typeof input.docId !== 'string' || input.docId.length === 0) return null;
        if (typeof input.origin !== 'string' || input.origin.length === 0) return null;
        if (typeof input.hlcTimestamp !== 'string' || !hlc.tryUnpack(input.hlcTimestamp))
            return null;
        if (typeof input.receivedAt !== 'string' || input.receivedAt.length === 0) {
            return null;
        }
        const update = validator.validate(input.update);
        if (!update.success) return null;
        return {...input, update: update.data} as ServerBranchEvent;
    }
    if (input.kind === 'merge') {
        if (typeof input.docId !== 'string' || input.docId.length === 0) return null;
        if (typeof input.mergeId !== 'string' || input.mergeId.length === 0) return null;
        if (typeof input.sourceBranchId !== 'string' || input.sourceBranchId.length === 0) {
            return null;
        }
        if (!isSafeInteger(input.sourceThroughEventIndex)) return null;
        if (typeof input.actor !== 'string' || input.actor.length === 0) return null;
        if (typeof input.createdAt !== 'string' || input.createdAt.length === 0) return null;
        return input as ServerBranchEvent;
    }
    return null;
}

function parsePresenceUsers(input: unknown[]): ServerPresenceUser[] | null {
    const users: ServerPresenceUser[] = [];
    for (const user of input) {
        const parsed = parsePresenceUser(user);
        if (!parsed) return null;
        users.push(parsed);
    }
    return users;
}

function parsePresenceUser(input: unknown): ServerPresenceUser | null {
    if (!isRecord(input)) return null;
    if (typeof input.userId !== 'string' || input.userId.length === 0) return null;
    if (typeof input.nickname !== 'string' || input.nickname.length === 0) return null;
    if (typeof input.color !== 'string' || input.color.length === 0) return null;
    if (!Array.isArray(input.sessions)) return null;
    const sessions: ServerPresenceSession[] = [];
    for (const session of input.sessions) {
        if (!isRecord(session)) return null;
        if (session.online !== true) return null;
        if (typeof session.actor !== 'string' || session.actor.length === 0) return null;
        if (typeof session.userId !== 'string' || session.userId !== input.userId) return null;
        if (typeof session.sessionId !== 'string' || session.sessionId.length === 0) return null;
        const actor = parseSessionActor(session.actor);
        if (!actor || actor.userId !== session.userId || actor.sessionId !== session.sessionId) {
            return null;
        }
        if (typeof session.nickname !== 'string' || session.nickname.length === 0) return null;
        if (typeof session.color !== 'string' || session.color.length === 0) return null;
        if (typeof session.lastSeenAt !== 'string' || session.lastSeenAt.length === 0) {
            return null;
        }
        if (session.branchId !== undefined && typeof session.branchId !== 'string') return null;
        if (
            session.selectionElementId !== undefined &&
            typeof session.selectionElementId !== 'string'
        ) {
            return null;
        }
        sessions.push({
            actor: session.actor,
            userId: session.userId,
            sessionId: session.sessionId,
            nickname: session.nickname,
            color: session.color,
            online: true,
            lastSeenAt: session.lastSeenAt,
            branchId: session.branchId,
            selectionElementId: session.selectionElementId,
        });
    }
    return {
        userId: input.userId,
        nickname: input.nickname,
        color: input.color,
        sessions,
    };
}

function isSafeInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseEphemeralMessage(input: unknown): EphemeralMessage<unknown> | null {
    if (!isRecord(input)) return null;
    if (typeof input.kind !== 'string' || input.kind.length === 0) return null;
    if (typeof input.id !== 'string' || input.id.length === 0) return null;
    if (typeof input.actor !== 'string' || input.actor.length === 0) return null;
    if (!('data' in input)) return null;
    if (input.path !== undefined && !isPath(input.path)) return null;
    if (input.clear !== undefined && typeof input.clear !== 'boolean') return null;
    if (input.expiresAt !== undefined && typeof input.expiresAt !== 'string') return null;
    return input as EphemeralMessage<unknown>;
}

function isPath(input: unknown): input is Path {
    if (!Array.isArray(input)) return false;
    return input.every((segment) => {
        if (!isRecord(segment)) return false;
        if (segment.type === 'key') {
            return typeof segment.key === 'string' || typeof segment.key === 'number';
        }
        if (segment.type === 'tag') {
            return typeof segment.key === 'string' && typeof segment.value === 'string';
        }
        return false;
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
