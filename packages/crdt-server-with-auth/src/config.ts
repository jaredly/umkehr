export type SignupMode = 'open' | 'invite-only';

export type ServerConfig = {
    baseUrl: string;
    trustedOrigins: string[];
    secret: string;
    signupMode: SignupMode;
    rpId: string;
    rpName: string;
    rpOrigin: string;
    magicLinkTtlSeconds: number;
    userInviteTtlSeconds: number;
    documentInviteTtlSeconds: number;
    freshSessionSeconds: number;
};
