export type RegisteredAppRoute = {routeId?: string; app: {id: string}};

export function routeIdForRegisteredApp(entry: RegisteredAppRoute) {
    return entry.routeId ?? entry.app.id;
}

export function resolveRegisteredApp<
    const Entries extends readonly [RegisteredAppRoute, ...RegisteredAppRoute[]],
>(
    entries: Entries,
    id: string,
): Entries[number] {
    const exact = entries.find((entry) => routeIdForRegisteredApp(entry) === id);
    if (exact) return exact;
    const appId = id.split('@', 1)[0] || id;
    return entries.find((entry) => entry.app.id === appId) ?? entries[0];
}
