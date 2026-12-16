import type { Locale } from '@/stores/ui-store'

const copy = {
  ar: {
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    newPassword: 'كلمة المرور الجديدة',
    passwordHint: '10 أحرف على الأقل',
    register: {
      title: 'أنشئ حسابك',
      description: 'سجّل لتنشئ متجرك على OrderFlow',
      submit: 'إنشاء الحساب',
      haveAccount: 'لديك حساب بالفعل؟',
      signIn: 'تسجيل الدخول',
    },
    verify: {
      title: 'أكد بريدك الإلكتروني',
      sent: 'أرسلنا رابط تأكيد إلى',
      instructions: 'افتح الرسالة واضغط الرابط، ثم ارجع لإنشاء متجرك.',
      resend: 'إرسال رابط جديد',
      resent: 'أرسلنا رابطًا جديدًا',
      confirming: 'جار تأكيد بريدك',
      confirmed: 'تم تأكيد بريدك',
      continue: 'متابعة',
      invalid: 'الرابط غير صالح أو مستخدم أو انتهت مدته. اطلب رابطًا جديدًا.',
    },
    signIn: {
      title: 'تسجيل الدخول',
      submit: 'دخول',
      submitting: 'جار الدخول',
      wrong: 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
      forgot: 'نسيت كلمة المرور؟',
      noAccount: 'ليس لديك حساب؟',
      register: 'أنشئ حسابًا',
    },
    forgot: {
      title: 'استعادة كلمة المرور',
      description: 'اكتب بريدك وسنرسل لك رابطًا لتعيين كلمة مرور جديدة.',
      submit: 'إرسال الرابط',
      sent: 'إن كان البريد مسجلًا فستصلك رسالة خلال دقائق. الرابط صالح لساعة واحدة.',
      back: 'العودة لتسجيل الدخول',
    },
    reset: {
      title: 'كلمة مرور جديدة',
      submit: 'حفظ كلمة المرور',
      done: 'تم تغيير كلمة المرور. سجّل الدخول بها.',
      invalid: 'الرابط غير صالح أو مستخدم أو انتهت مدته. اطلب رابطًا جديدًا.',
    },
    accept: {
      title: 'انضم إلى المتجر',
      description: 'اختر كلمة مرور لتدخل إلى المتجر.',
      submit: 'حفظ والدخول',
      invalid: 'رابط الدعوة غير صالح أو مستخدم أو انتهت مدته. اطلب من مالك المتجر رابطًا جديدًا.',
    },
    disabled: {
      title: 'لا يمكنك الدخول إلى المتجر',
      description: 'تم إيقاف حسابك في هذا المتجر. تواصل مع مالك المتجر.',
    },
  },
  en: {
    email: 'Email',
    password: 'Password',
    newPassword: 'New password',
    passwordHint: 'At least 10 characters',
    register: {
      title: 'Create your account',
      description: 'Sign up to create your store on OrderFlow',
      submit: 'Create account',
      haveAccount: 'Already have an account?',
      signIn: 'Sign in',
    },
    verify: {
      title: 'Confirm your email',
      sent: 'We sent a confirmation link to',
      instructions: 'Open the message and follow the link, then come back to create your store.',
      resend: 'Send a new link',
      resent: 'We sent a new link',
      confirming: 'Confirming your email',
      confirmed: 'Your email is confirmed',
      continue: 'Continue',
      invalid: 'This link is invalid, used, or expired. Ask for a new one.',
    },
    signIn: {
      title: 'Sign in',
      submit: 'Sign in',
      submitting: 'Signing in',
      wrong: 'The email or password is incorrect',
      forgot: 'Forgot your password?',
      noAccount: 'No account yet?',
      register: 'Create one',
    },
    forgot: {
      title: 'Reset your password',
      description: 'Enter your email and we will send you a link to set a new password.',
      submit: 'Send the link',
      sent: 'If this email is registered, a message is on its way. The link works for one hour.',
      back: 'Back to sign in',
    },
    reset: {
      title: 'New password',
      submit: 'Save password',
      done: 'Your password is changed. Sign in with it.',
      invalid: 'This link is invalid, used, or expired. Ask for a new one.',
    },
    accept: {
      title: 'Join the store',
      description: 'Choose a password to enter the store.',
      submit: 'Save and enter',
      invalid: 'This invitation link is invalid, used, or expired. Ask the store owner for a new one.',
    },
    disabled: {
      title: 'You cannot enter the store',
      description: 'Your access to this store is turned off. Contact the store owner.',
    },
  },
} as const

export function authMessages(locale: Locale) {
  return copy[locale]
}
