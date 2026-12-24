examples/react-crdt-server: the react-crdt-server currently has a somewhat weaksauce notion of a user, in that it just has userids, no passwords or anything. userids also don't influence access to documents.

Let's make this into something more real:

-> user table, with
    - id
    - username(unique)
    - display name
    - email address
-> email verification table, with
    - email address
    - token
    - expires
-> user auth table, with
    - user-id
    - auth-id
    - passkey public key
-> user access table, with
    - user-id
    - doc-id
    - access level (read / write / admin)
        -> admin means they can add/remove/edit user access rows for a document
        -> admins cannot remove themselves, or make themselves non-admins
-> user invite table,
    - invite-creator-uid
    - token
    - expires
-> user access invite table, with
    - inviting user id
    - invited user id / email address
    - doc-id
    - access level

If there's already some open source library that can take care of all of that bookkeeping, that'd be great. otherwise, we should roll it into a package that we can publish.

Note that we're supporting only passkeys and magic links. no need for normal passwords.

Documents also need a 'public' field on their metadata, indicating whether they're publicly readable.
