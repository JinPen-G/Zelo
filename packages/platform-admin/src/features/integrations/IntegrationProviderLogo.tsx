/** 第三方服务商官方风格品牌图标。品牌主色保持独立于租户主题色，与极简浅/深双模式柔和底块搭配。 */
import type { TenantIntegrationCapability, TenantIntegrationProvider } from "@rental-os/platform-contracts/tenant-integrations";
import { CreditCard, HardDrive, Mail, MessageSquare } from "lucide-react";

const FALLBACK_ICONS = {
  payment: CreditCard,
  sms: MessageSquare,
  email: Mail,
  file: HardDrive,
} as const;

/** 阿里云官方「[-]」图形标（源自 @ant-design/icons-svg AliyunOutlined 矢量路径）。 */
function AliyunLogo() {
  return (
    <svg viewBox="64 64 896 896" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M959.2 383.9c-.3-82.1-66.9-148.6-149.1-148.6H575.9l21.6 85.2 201 43.7a42.58 42.58 0 0132.9 39.7c.1.5.1 216.1 0 216.6a42.58 42.58 0 01-32.9 39.7l-201 43.7-21.6 85.3h234.2c82.1 0 148.8-66.5 149.1-148.6V383.9zM225.5 660.4a42.58 42.58 0 01-32.9-39.7c-.1-.6-.1-216.1 0-216.6.8-19.4 14.6-35.5 32.9-39.7l201-43.7 21.6-85.2H213.8c-82.1 0-148.8 66.4-149.1 148.6V641c.3 82.1 67 148.6 149.1 148.6H448l-21.6-85.3-200.9-43.9zm200.9-158.8h171v21.3h-171z" />
    </svg>
  );
}

/** 腾讯云双翼流云标志。 */
function TencentCloudLogo() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true" focusable="false">
      <path
        fill="#00A4FF"
        d="M17.4 11.1A5.25 5.25 0 0 0 7.45 9.15a3.7 3.7 0 0 0-3.25 3.68 3.68 3.68 0 0 0 1.44 2.92c.46.36 1.07.18 1.24-.38.28-.92 1.13-1.57 2.12-1.57h7.75c1.1 0 2 .82 2.15 1.88a3.6 3.6 0 0 0 1.6-3c0-1.64-1.2-3.02-2.8-3.28l-.3-.3Z"
        opacity="0.34"
      />
      <path
        fill="currentColor"
        d="M17.35 10.65a5.35 5.35 0 0 0-10.17-1.6 3.9 3.9 0 0 0-3.68 3.9c0 2.15 1.75 3.9 3.9 3.9h9.25a3.75 3.75 0 0 0 .7-7.44v1.24Zm-.7 4.4H7.4a2.1 2.1 0 0 1-.2-4.19l1.05-.1.36-.99a3.55 3.55 0 0 1 6.76.33l.26.94.96.15a1.95 1.95 0 0 1-.3 3.86h.36Z"
      />
      <path
        fill="#00A4FF"
        d="M9.15 17.95h6.1a.85.85 0 0 0 0-1.7h-6.1a.85.85 0 0 0 0 1.7Z"
      />
    </svg>
  );
}

/** 支付宝「支」字官方标识（源自 @ant-design/icons-svg AlipayOutlined 矢量路径）。 */
function AlipayLogo() {
  return (
    <svg viewBox="64 64 896 896" width="19" height="19" fill="currentColor" fillRule="evenodd" aria-hidden="true" focusable="false">
      <path d="M557.2 129a6.68 6.68 0 016.72 6.65V250.2h243.8a6.74 6.74 0 016.65 6.84c.02 23.92-6.05 54.69-19.85 54.69H563.94v81.1h166.18c7.69 0 13.8 6.51 13.25 14.18l-.11 1.51c-.7 90.2-30.63 180.64-79.52 259.65l8.71 3.82c77.3 33.48 162.15 60.85 267.15 64.14a21.08 21.08 0 0120.38 22.07l-.2 3.95c-3.34 59.57-20 132.85-79.85 132.85-8.8 0-17.29-.55-25.48-1.61-78.04-9.25-156.28-57.05-236.32-110.27l-17.33-11.57-13.15-8.83a480.83 480.83 0 01-69.99 57.25 192.8 192.8 0 01-19.57 11.08c-65.51 39.18-142.21 62.6-227.42 62.62-118.2 0-204.92-77.97-206.64-175.9l-.03-2.95.03-1.7c1.66-98.12 84.77-175.18 203-176.72l3.64-.03c102.92 0 186.66 33.54 270.48 73.14l.44.38 1.7-3.47c21.27-44.14 36.44-94.95 42.74-152.06h-324.8a6.64 6.64 0 01-6.63-6.62c-.04-21.86 6-54.91 19.85-54.91h162.1v-81.1H191.92a6.71 6.71 0 01-6.64-6.85c-.01-22.61 6.06-54.68 19.86-54.68h231.4v-64.85l.02-1.99c.9-30.93 23.72-54.36 120.64-54.36M256.9 619c-74.77 0-136.53 39.93-137.88 95.6l-.02 1.26.08 3.24a92.55 92.55 0 001.58 13.64c20.26 96.5 220.16 129.71 364.34-36.59l-8.03-4.72C405.95 650.11 332.94 619 256.9 619" />
    </svg>
  );
}

/** 微信支付官方标志（源自 @ant-design/icons-svg WechatFilled 矢量路径）。 */
function WechatPayLogo() {
  return (
    <svg viewBox="64 64 896 896" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M690.1 377.4c5.9 0 11.8.2 17.6.5-24.4-128.7-158.3-227.1-319.9-227.1C209 150.8 64 271.4 64 420.2c0 81.1 43.6 154.2 111.9 203.6a21.5 21.5 0 019.1 17.6c0 2.4-.5 4.6-1.1 6.9-5.5 20.3-14.2 52.8-14.6 54.3-.7 2.6-1.7 5.2-1.7 7.9 0 5.9 4.8 10.8 10.8 10.8 2.3 0 4.2-.9 6.2-2l70.9-40.9c5.3-3.1 11-5 17.2-5 3.2 0 6.4.5 9.5 1.4 33.1 9.5 68.8 14.8 105.7 14.8 6 0 11.9-.1 17.8-.4-7.1-21-10.9-43.1-10.9-66 0-135.8 132.2-245.8 295.3-245.8zm-194.3-86.5c23.8 0 43.2 19.3 43.2 43.1s-19.3 43.1-43.2 43.1c-23.8 0-43.2-19.3-43.2-43.1s19.4-43.1 43.2-43.1zm-215.9 86.2c-23.8 0-43.2-19.3-43.2-43.1s19.3-43.1 43.2-43.1 43.2 19.3 43.2 43.1-19.4 43.1-43.2 43.1zm586.8 415.6c56.9-41.2 93.2-102 93.2-169.7 0-124-120.8-224.5-269.9-224.5-149 0-269.9 100.5-269.9 224.5S540.9 847.5 690 847.5c30.8 0 60.6-4.4 88.1-12.3 2.6-.8 5.2-1.2 7.9-1.2 5.2 0 9.9 1.6 14.3 4.1l59.1 34c1.7 1 3.3 1.7 5.2 1.7a9 9 0 006.4-2.6 9 9 0 002.6-6.4c0-2.2-.9-4.4-1.4-6.6-.3-1.2-7.6-28.3-12.2-45.3-.5-1.9-.9-3.8-.9-5.7.1-5.9 3.1-11.2 7.6-14.5zM600.2 587.2c-19.9 0-36-16.1-36-35.9 0-19.8 16.1-35.9 36-35.9s36 16.1 36 35.9c0 19.8-16.2 35.9-36 35.9zm179.9 0c-19.9 0-36-16.1-36-35.9 0-19.8 16.1-35.9 36-35.9s36 16.1 36 35.9a36.08 36.08 0 01-36 35.9z" />
    </svg>
  );
}

/** Stripe 官方「S」字母标。 */
function StripeLogo() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M13.98 10.48c-1.56-.56-2.42-.97-2.42-1.7 0-.62.54-1.01 1.44-1.01 1.4 0 2.75.47 3.78 1l.55-3.4c-.88-.42-2.2-.84-4.18-.84-1.55 0-2.85.41-3.79 1.18-.98.8-1.5 1.94-1.5 3.34 0 2.48 1.52 3.55 3.98 4.44 1.56.56 2.12.97 2.12 1.66 0 .68-.56 1.1-1.66 1.1-1.45 0-3.13-.58-4.38-1.32l-.56 3.45c1.12.64 2.9 1.15 4.84 1.15 1.64 0 3.01-.39 3.96-1.14 1.04-.82 1.57-2.02 1.57-3.54 0-2.54-1.54-3.6-3.75-4.37Z" />
    </svg>
  );
}

/** S3 对象存储桶（Bucket）标志。 */
function S3BucketLogo() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M5.2 7.2 6.8 18.4c.14.97 2.42 1.85 5.2 1.85s5.06-.88 5.2-1.85L18.8 7.2"
        fill="currentColor"
        fillOpacity="0.18"
      />
      <ellipse cx="12" cy="7.2" rx="6.8" ry="2.25" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M5.2 7.2 6.8 18.2c.14 1.02 2.42 1.95 5.2 1.95s5.06-.93 5.2-1.95L18.8 7.2"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.05 12.9c1.22.92 3.42 1.5 5.95 1.5s4.73-.58 5.95-1.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.72"
      />
    </svg>
  );
}

/** SMTP 邮件协议双色信封标志。 */
function SmtpMailLogo() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true" focusable="false">
      <rect x="3" y="5.5" width="18" height="13" rx="2.6" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.75" />
      <path d="M4.2 7.2 11.2 12.45a1.35 1.35 0 0 0 1.6 0L19.8 7.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IntegrationProviderLogo({
  provider,
  capability,
}: {
  provider: TenantIntegrationProvider;
  capability: TenantIntegrationCapability;
}) {
  switch (provider) {
    case "alipay":
      return <AlipayLogo />;
    case "wechat_pay":
      return <WechatPayLogo />;
    case "stripe":
      return <StripeLogo />;
    case "aliyun_sms":
    case "aliyun_oss":
      return <AliyunLogo />;
    case "tencent_sms":
    case "tencent_cos":
      return <TencentCloudLogo />;
    case "s3_compatible":
      return <S3BucketLogo />;
    case "smtp":
      return <SmtpMailLogo />;
    default: {
      const Fallback = FALLBACK_ICONS[capability];
      return <Fallback size={18} />;
    }
  }
}
