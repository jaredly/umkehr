export type ServerCrypto = {
    randomUUID(): string;
    randomToken(bytes?: number): string;
    sha256Hex(input: string | Uint8Array): string;
};
