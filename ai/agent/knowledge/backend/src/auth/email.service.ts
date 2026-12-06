import { Injectable } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class EmailService {
  constructor(
    private readonly mailerService: MailerService,
    private readonly config: ConfigService,
  ) {}
  // 发送激活邮件
  async sendActivationEmail(
    email: string,
    username: string,
    token: string,
  ): Promise<void> {
    const baseUrl = this.config.get<string>(
      'APP_PUBLIC_URL',
      'http://localhost:3000',
    );
    const link = `${baseUrl}/auth/verify-email?token=${token}`;
    await this.mailerService.sendMail({
      to: email,
      subject: '激活您的知识库账户',
      text: `您好${username}，点击以下链接激活您的账户(有效期5分钟)：${link}`,
      html: `
      <p>您好 <strong>${username}</strong>！<p>
      <p>欢迎注册知识库，请点击下方链接激活账户(有效期5分钟)：<p>
      <p><a href="${link}">${link}</a></p>
      <p>如非本人操作，请忽略此邮件。</p>
      `,
    });
  }
}
