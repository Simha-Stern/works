export const productPolicy = {
  emailIngestion: {
    provider: 'provider-neutral-signed-webhook-or-forwarding',
    commercialProviderSelected: null,
    inboundSecurity: ['hmac-sha256', 'timestamp-window', 'idempotency-key', 'message-id-unique'],
    sourceAliasAndSenderGroups: true
  },
  jobValidity: {
    defaultExpiryDays: 30,
    expiryNotificationDays: 7,
    priority: ['application-deadline', 'published-at-plus-default', 'approval-at-plus-default']
  },
  membersAccess: {
    audience: 'approved-subscriber-only',
    verifiedSubscriberRequired: true
  },
  audiences: {
    stageOneAssignment: 'manual',
    automaticAssignmentPrerequisites: [
      'approved-job-extraction-metrics',
      'no-sensitive-personal-attribute-filtering',
      'operator-review'
    ]
  },
  delivery: {
    provider: 'smtp-via-nodemailer',
    frequencies: ['immediate', 'daily', 'weekly'],
    consentRequired: true,
    unsubscribeRequired: true,
    suppressionBeforeSendRequired: true
  },
  privacy: {
    explicitConsent: true,
    consentVersionRecorded: true,
    privacyNoticeRequiredBeforeProduction: true,
    lawfulBasisReviewRequiredBeforeProduction: true,
    noSensitivePersonalTargeting: true
  },
  translation: {
    includedInMvp: false
  },
  retention: {
    emailsDays: 365,
    attachmentsDays: 365,
    extractionResultsDays: 365,
    subscribersDays: 730,
    auditLogsDays: 2555
  }
}

export function getProductPolicy () {
  return {
    ...productPolicy,
    expiry: {
      defaultDays: Number(process.env.JOB_DEFAULT_EXPIRY_DAYS ?? productPolicy.jobValidity.defaultExpiryDays),
      notificationDays: Number(process.env.JOB_EXPIRY_NOTIFY_DAYS ?? productPolicy.jobValidity.expiryNotificationDays)
    }
  }
}
