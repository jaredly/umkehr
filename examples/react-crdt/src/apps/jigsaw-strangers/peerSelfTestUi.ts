import type {PeerSelfTestStatus} from '../../lib/peerjs/peerSelfTest';

export function peerSelfTestFailureMessage(status: Extract<PeerSelfTestStatus, {kind: 'failed'}>) {
    const initiator = status.details?.initiator;
    const receiver = status.details?.receiver;
    const candidateKinds = [
        ...(initiator?.localCandidateAddressKinds ?? []),
        ...(initiator?.remoteCandidateAddressKinds ?? []),
        ...(receiver?.localCandidateAddressKinds ?? []),
        ...(receiver?.remoteCandidateAddressKinds ?? []),
    ];
    const onlyMdnsCandidates =
        candidateKinds.length > 0 && candidateKinds.every((kind) => kind === 'mdns-hostname');
    if (onlyMdnsCandidates) {
        return 'Your browser only exposed mDNS WebRTC candidates and could not open a local PeerJS data channel. In Brave, set WebRTC IP handling to "Default public and private interfaces", or use a browser/profile that allows local WebRTC candidates.';
    }
    return `${status.message} Check browser WebRTC/IP privacy settings, disable Brave Shields for this local page, or configure a TURN server fallback.`;
}
