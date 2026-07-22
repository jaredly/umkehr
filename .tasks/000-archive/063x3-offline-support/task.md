examples/notes-with-auth: the way this is currently architected, we're relying on the server being up to load anything. which is entirely contrary to the whole local-first ethos. What is required to fix this?
Obviously listing remote documents requires a server connection.
But opening & editing documents that you have locally persisted should be entirely doable in offline mode.
Also, you should be able to create local-only documents without having logged in, and then when you login, those documents should get created on the server.
