import type {SqliteDatabase} from './sqlite';
import type {AccessLevel} from './access';

export type DocumentSummary = {
    docId: string;
    appId: string;
    schemaVersion: number;
    schemaFingerprint: string;
    schemaFingerprintHash: string;
    title: string;
    public: boolean;
    accessLevel: AccessLevel;
    createdAt: string;
    lastAccessedAt: string;
    branchCount: number;
    eventCount: number;
    artifacts: unknown[];
};

type SummaryRow = Omit<DocumentSummary, 'public' | 'artifacts'> & {
    isPublic: number;
    artifactsJson: string;
};

export class DocumentRepository {
    constructor(private readonly database: SqliteDatabase) {}

    listVisible(userId: string | null): DocumentSummary[] {
        return this.database
            .query<SummaryRow, [string]>(
                `select
                    d.docId,
                    d.appId,
                    d.schemaVersion,
                    d.schemaFingerprint,
                    d.schemaFingerprintHash,
                    d.artifactsJson,
                    m.title,
                    m.public as isPublic,
                    case
                        when a.accessLevel = 'admin' then 'admin'
                        when a.accessLevel = 'write' then 'write'
                        when a.accessLevel = 'read' then 'read'
                        else 'read'
                    end as accessLevel,
                    m.createdAt,
                    m.lastAccessedAt,
                    count(distinct b.branchId) as branchCount,
                    count(e.eventIndex) as eventCount
                 from documents d
                 join document_metadata m on m.docId = d.docId
                 left join document_access a on a.docId = d.docId and a.userId = ?
                 left join branches b on b.docId = d.docId
                 left join branch_events e on e.docId = b.docId and e.branchId = b.branchId
                 where m.public = 1 or a.userId is not null
                 group by d.docId
                 order by lower(m.title), d.docId`,
            )
            .all(userId ?? '')
            .map(rowToSummary);
    }

    getVisible(userId: string | null, docId: string) {
        return this.listVisible(userId).find(document => document.docId === docId) ?? null;
    }

    listGrants(docId: string) {
        return this.database
            .query<
                {
                    userId: string;
                    displayName: string;
                    email: string;
                    accessLevel: AccessLevel;
                    createdAt: string;
                    updatedAt: string;
                },
                [string]
            >(
                `select
                    a.userId,
                    u.name as displayName,
                    u.email,
                    a.accessLevel,
                    a.createdAt,
                    a.updatedAt
                 from document_access a
                 join "user" u on u.id = a.userId
                 where a.docId = ? and u.archivedAt is null
                 order by
                    case a.accessLevel when 'admin' then 1 when 'write' then 2 else 3 end,
                    lower(u.name),
                    u.id`,
            )
            .all(docId);
    }

    listPendingInvites(docId: string) {
        return this.database
            .query<
                {
                    id: string;
                    invitedEmail: string;
                    accessLevel: AccessLevel;
                    expiresAt: string;
                    createdAt: string;
                },
                [string]
            >(
                `select id, invitedEmail, accessLevel, expiresAt, createdAt
                 from document_access_invite
                 where docId = ? and acceptedAt is null and cancelledAt is null
                 order by createdAt desc`,
            )
            .all(docId);
    }

    listCreatedUserInvites(creatorUserId: string) {
        return this.database
            .query<
                {id: string; invitedEmail: string; expiresAt: string; createdAt: string},
                [string]
            >(
                `select id, invitedEmail, expiresAt, createdAt
                 from user_invite
                 where creatorUserId = ? and consumedAt is null and cancelledAt is null
                 order by createdAt desc`,
            )
            .all(creatorUserId);
    }
}

function rowToSummary(row: SummaryRow): DocumentSummary {
    let artifacts: unknown[] = [];
    try {
        const parsed = JSON.parse(row.artifactsJson);
        if (Array.isArray(parsed)) artifacts = parsed;
    } catch {
        // Invalid manifests fail closed to an empty public manifest.
    }
    const {isPublic, artifactsJson: _artifactsJson, ...summary} = row;
    return {...summary, public: Boolean(isPublic), artifacts};
}
