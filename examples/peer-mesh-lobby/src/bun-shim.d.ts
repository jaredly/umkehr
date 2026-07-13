declare const process: {
    env: Record<string, string | undefined>;
};

declare const Bun: {
    serve(options: {
        hostname?: string;
        port: number;
        fetch(request: Request): Response | Promise<Response>;
    }): unknown;
    file(path: string): {
        text(): Promise<string>;
    };
};

declare module 'bun:sqlite' {
    export class Database {
        constructor(path?: string);
        exec(sql: string): void;
        query<T = unknown>(sql: string): {
            get(...params: unknown[]): T | null;
            all(...params: unknown[]): T[];
            run(...params: unknown[]): {changes: number};
        };
        transaction<TArgs extends unknown[], TResult>(fn: (...args: TArgs) => TResult): (...args: TArgs) => TResult;
        close(): void;
    }
}
