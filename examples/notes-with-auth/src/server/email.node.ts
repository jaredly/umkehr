import nodemailer from 'nodemailer';
import type {ExampleServerConfig} from './exampleConfig';
import {CapturedEmailSender, type EmailSender} from '@umkehr/crdt-server-with-auth';

export function createEmailSender(config: ExampleServerConfig): EmailSender {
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
