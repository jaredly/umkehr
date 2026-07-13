import {
    defaultSocialProfile,
    sanitizeSocialName,
    socialColorPalette,
} from './socialProtocol';
import type {JigsawSocialProfile} from './socialTypes';

const storageKey = 'umkehr:jigsaw-strangers:social-profile:v1';

export function loadLocalSocialProfile(actor: string): JigsawSocialProfile {
    const fallback = defaultSocialProfile(actor);
    if (typeof localStorage === 'undefined') return fallback;
    try {
        const parsed = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
        if (
            parsed &&
            typeof parsed === 'object' &&
            typeof parsed.name === 'string' &&
            typeof parsed.color === 'string' &&
            (socialColorPalette as readonly string[]).includes(parsed.color)
        ) {
            return {
                actor,
                name: sanitizeSocialName(parsed.name),
                color: parsed.color,
            };
        }
    } catch {
        return fallback;
    }
    return fallback;
}

export function saveLocalSocialProfile(profile: JigsawSocialProfile) {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
        storageKey,
        JSON.stringify({
            name: sanitizeSocialName(profile.name),
            color: profile.color,
            updatedAt: new Date().toISOString(),
        }),
    );
}

