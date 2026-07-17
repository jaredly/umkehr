import nodemailer from 'nodemailer';
import type {ServerConfig} from './config';

export type AuthEmail = {
    kind:
        | 'magic-link'
        | 'email-verification'
        | 'email-change'
        | 'user-invite'
        | 'document-invite';
    to: string;
    subject: string;
    text: string;
    url: string;
};

export interface EmailSender {
    send(message: AuthEmail): Promise<void>;
}

export class CapturedEmailSender implements EmailSender {
    readonly messages: AuthEmail[] = [];

    async send(message: AuthEmail) {
        this.messages.push(structuredClone(message));
    }
}

export function createEmailSender(config: ServerConfig): EmailSender {
    if (config.email.transport === 'capture') return new CapturedEmailSender();
    const smtp = config.email.smtp;
    if (!smtp) throw new Error('SMTP configuration is required.');
    const transport = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth:
            smtp.username && smtp.password
                ? {user: smtp.username, pass: smtp.password}
                : undefined,
    });
    return {
        async send(message) {
            await transport.sendMail({
                from: config.email.from,
                to: message.to,
                subject: message.subject,
                text: message.text,
            });
        },
    };
}

export function sendMagicLink(email: EmailSender, to: string, url: string) {
    return email.send({
        kind: 'magic-link',
        to,
        subject: 'Sign in to Umkehr',
        text: `Open this single-use link to sign in:\n\n${url}\n`,
        url,
    });
}

export function sendEmailVerification(email: EmailSender, to: string, url: string) {
    return email.send({
        kind: 'email-verification',
        to,
        subject: 'Verify your Umkehr email',
        text: `Open this single-use link to verify your email:\n\n${url}\n`,
        url,
    });
}

export function sendEmailChangeConfirmation(email: EmailSender, to: string, url: string) {
    return email.send({
        kind: 'email-change',
        to,
        subject: 'Confirm your Umkehr email change',
        text: `Open this single-use link to confirm your email change:\n\n${url}\n`,
        url,
    });
}

export function sendDocumentInvitation(email: EmailSender, to: string, url: string) {
    return email.send({
        kind: 'document-invite',
        to,
        subject: 'You were invited to an Umkehr document',
        text: `Open this single-use link to accept the document invitation:\n\n${url}\n`,
        url,
    });
}

export function sendUserInvitation(email: EmailSender, to: string, url: string) {
    return email.send({
        kind: 'user-invite',
        to,
        subject: 'You were invited to Umkehr',
        text: `Open this single-use link to create or reactivate your account:\n\n${url}\n`,
        url,
    });
}
