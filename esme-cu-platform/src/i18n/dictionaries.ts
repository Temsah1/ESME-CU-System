export type Locale = 'en' | 'ar';

export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_STORAGE_KEY = 'ESME_CU_LOCALE_V1';

export type TranslationDictionary = typeof EN_DICTIONARY;
export type TranslationKey = keyof TranslationDictionary;

export const EN_DICTIONARY = {
  // Navigation groups
  'nav.group.Core Command': 'Core Command',
  'nav.group.Organization & People': 'Organization & People',
  'nav.group.Operations & Execution': 'Operations & Execution',
  'nav.group.Public Channels & Content': 'Public Channels & Content',
  'nav.group.System & Governance': 'System & Governance',

  // Navigation items (exact DashboardView IDs from src/components/dashboard/nav.ts)
  'nav.item.overview': 'Overview',
  'nav.item.notifications': 'Alerts & Email',
  'nav.item.messages': 'Messages',
  'nav.item.decision_center': 'Decision Center',
  'nav.item.action_center': 'Action Center',
  'nav.item.kpi_analytics': 'KPI & Analytics',
  'nav.item.season_planner': 'Season Planner',
  'nav.item.seasons_objectives': 'Seasons & Objectives',
  'nav.item.members': 'Members Directory',
  'nav.item.committees': 'Committees & Teams',
  'nav.item.skill_matrix': 'L0–L4 Skill Matrix',
  'nav.item.tasks': 'Tasks Command',
  'nav.item.submissions': 'Submissions Review',
  'nav.item.scoring': 'Points & Ledger',
  'nav.item.rewards': 'Bonuses & Warnings',
  'nav.item.website_cms': 'Website CMS',
  'nav.item.media_library': 'Media Library',
  'nav.item.social_media': 'Meta Post Insights',
  'nav.item.audit_log': 'Audit Trail',
  'nav.item.report_builder': 'Report Export',
  'nav.item.moderator': 'IT Moderator Tools',
  'nav.item.settings': 'Settings & Backups',

  // Shell & Chrome
  'shell.brand.subtitle': 'CU Chapter · Workspace',
  'shell.role.primaryAdmin': 'Primary Admin',
  'shell.action.publicWebsite': 'Public Website',
  'shell.action.signOut': 'Sign out',
  'shell.action.toggleThemeLight': 'Switch to light mode',
  'shell.action.toggleThemeDark': 'Switch to dark mode',
  'shell.action.openNav': 'Open navigation',
  'shell.action.closeNav': 'Close navigation',
  'shell.action.searchCommands': 'Search…',
  'shell.action.switchLanguage': 'العربية',
  'shell.action.switchLanguageAria': 'Switch language to Arabic',
  'shell.notifications.title': 'Notifications',
  'shell.notifications.markAllRead': 'Mark all read',
  'shell.notifications.empty': "You're all caught up.",
  'shell.footer.sync': 'Chapter OS · Live Sync',
  'shell.section.navigate': 'Navigate',
  'shell.fallback.loadingView': 'Loading workspace view…',

  // Guards & Auth
  'guard.restoring': 'Restoring your session…',
  'guard.unconfiguredTitle': 'Authentication is not configured',
  'guard.unconfiguredDetail': 'This deployment has no authentication provider configured.',
  'guard.accessDenied.title': 'Access restricted',
  'guard.accessDenied.signInTitle': 'Sign-in required',
  'guard.accessDenied.signInDetail':
    'Sign in to open the chapter workspace. Creating an account is enough — nobody inside the chapter has to approve it.',
  'guard.accessDenied.backToWebsite': 'Return to the website',

  // Error Boundaries
  'errorBoundary.route.title': 'This view hit an unexpected error',
  'errorBoundary.widget.title': 'Section failed to render',
  'errorBoundary.description':
    'The rest of the platform is unaffected. You can retry loading this section or return to the overview.',
  'errorBoundary.action.retry': 'Try again',
  'errorBoundary.action.overview': 'Back to overview',
  'errorBoundary.action.home': 'Go to homepage',
  'errorBoundary.detailsLabel': 'Error reference',

  // Common UI
  'common.loading': 'Loading…',
  'common.search': 'Search…',
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.create': 'Create',
  'common.delete': 'Delete',
  'common.archive': 'Archive',
  'common.restore': 'Restore',
  'common.refresh': 'Refresh',
  'common.allCommittees': 'All Committees',

  // Tasks Feature
  'tasks.title': 'Tasks Command',
  'tasks.subtitle': 'Coordinate committee deliverables, deadlines, and review handoffs.',
  'tasks.action.newTask': 'New Task',
  'tasks.status.todo': 'To Do',
  'tasks.status.in_progress': 'In Progress',
  'tasks.status.in_review': 'In Review',
  'tasks.status.approved': 'Done',
  'tasks.status.rejected': 'Needs Revision',
  'tasks.empty': 'No tasks match the current filters.',

  // Members Feature
  'members.title': 'Members Directory',
  'members.subtitle': 'Manage chapter members, committee assignments, and account access.',
  'members.action.addMember': 'Add Member',
  'members.action.refreshDirectory': 'Refresh Directory',
  'members.empty': 'No members match the current filters.',

  // Committees
  'committees.title': 'Committees & Leadership',
  'committees.action.create': 'Create Committee',
  'committees.searchPlaceholder': 'Search committees by name, acronym or description…',
  'committees.action.refreshCommittees': 'Refresh committees',
  'committees.action.refreshDirectory': 'Refresh directory',

  // Season Planner
  'seasonPlanner.title': 'Season Planner',
  'seasonPlanner.action.add': 'Add Milestone / Event',
  'seasonPlanner.action.copyPlan': 'Copy the transcribed plan',

  // Website CMS
  'cms.title': 'Public website content',
  'cms.subtitle':
    'The words, blocks, links and pictures of the public page. Editing changes a draft; publishing puts it on the page.',
  'cms.action.saveDraft': 'Save draft',
  'cms.action.publish': 'Publish live page',
  'cms.action.discard': 'Discard draft',
  'cms.status.synced': 'Live page matches the draft',
  'cms.notePlaceholder': 'What changed (optional)',

  // Rewards & Discipline
  'rewards.title': 'Bonuses & Warnings',
  'rewards.tab.policy': 'Permission matrix',
  'rewards.searchPlaceholder': 'Search by member, issuer or reason…',

  // KPI & Analytics
  'kpi.title': 'Organization KPI & Analytics',
  'kpi.targets.title': 'Season KPI Targets',
  'kpi.targets.subtitle': 'Chapter and committee measurable targets synced with esme_kpi_targets.',
  'kpi.targets.empty': 'No KPI targets have been recorded yet.',
  'kpi.targets.action.save': 'Save KPI Target',
  'kpi.targets.field.season': 'Season',
  'kpi.targets.field.metric': 'Metric',
  'kpi.targets.field.target': 'Target',
  'kpi.targets.field.actual': 'Actual (optional)',

  // Audit Trail
  'audit.title': 'Chapter Governance & Audit Trail',
  'audit.searchPlaceholder': 'Search audit trail by actor, action, or details...',
  'audit.filter.allDomains': 'All Entity Domains',

  // Settings & Backups
  'settings.title': 'Platform Settings & Data Backups',
  'settings.subtitle':
    'Manage local storage persistence, data backups, JSON snapshot restoration, and appearance configurations.',
} as const;

export const AR_DICTIONARY: Record<TranslationKey, string> = {
  // Navigation groups
  'nav.group.Core Command': 'القيادة الأساسية',
  'nav.group.Organization & People': 'الهيكل والأعضاء',
  'nav.group.Operations & Execution': 'العمليات والتنفيذ',
  'nav.group.Public Channels & Content': 'القنوات والمحتوى العام',
  'nav.group.System & Governance': 'النظام والحوكمة',

  // Navigation items
  'nav.item.overview': 'نظرة عامة',
  'nav.item.notifications': 'التنبيهات والبريد',
  'nav.item.messages': 'الرسائل',
  'nav.item.decision_center': 'مركز القرارات',
  'nav.item.action_center': 'مركز الإجراءات',
  'nav.item.kpi_analytics': 'مؤشرات الأداء والتحليلات',
  'nav.item.season_planner': 'مخطط الموسم',
  'nav.item.seasons_objectives': 'المواسم والأهداف',
  'nav.item.members': 'دليل الأعضاء',
  'nav.item.committees': 'اللجان والفرق',
  'nav.item.skill_matrix': 'مصفوفة المهارات L0–L4',
  'nav.item.tasks': 'إدارة المهام',
  'nav.item.submissions': 'مراجعة التسليمات',
  'nav.item.scoring': 'النقاط والسجل',
  'nav.item.rewards': 'المكافآت والإنذارات',
  'nav.item.website_cms': 'إدارة محتوى الموقع',
  'nav.item.media_library': 'مكتبة الوسائط',
  'nav.item.social_media': 'إحصائيات ميتا',
  'nav.item.audit_log': 'سجل التدقيق',
  'nav.item.report_builder': 'تصدير التقارير',
  'nav.item.moderator': 'أدوات المشرف التقني',
  'nav.item.settings': 'الإعدادات والنسخ الاحتياطي',

  // Shell & Chrome
  'shell.brand.subtitle': 'فرع القاهرة · مساحة العمل',
  'shell.role.primaryAdmin': 'المسؤول الرئيسي',
  'shell.action.publicWebsite': 'الموقع العام',
  'shell.action.signOut': 'تسجيل الخروج',
  'shell.action.toggleThemeLight': 'التبديل إلى الوضع الفاتح',
  'shell.action.toggleThemeDark': 'التبديل إلى الوضع الداكن',
  'shell.action.openNav': 'فتح القائمة',
  'shell.action.closeNav': 'إغلاق القائمة',
  'shell.action.searchCommands': 'بحث…',
  'shell.action.switchLanguage': 'EN',
  'shell.action.switchLanguageAria': 'تغيير اللغة إلى الإنجليزية',
  'shell.notifications.title': 'الإشعارات',
  'shell.notifications.markAllRead': 'تحديد الكل كمقروء',
  'shell.notifications.empty': 'لا توجد إشعارات جديدة.',
  'shell.footer.sync': 'نظام الفرع · مزامنة مباشرة',
  'shell.section.navigate': 'التنقل',
  'shell.fallback.loadingView': 'جاري تحميل الشاشة…',

  // Guards & Auth
  'guard.restoring': 'جاري استعادة الجلسة…',
  'guard.unconfiguredTitle': 'المصادقة غير مُهيأة',
  'guard.unconfiguredDetail': 'لا يوجد مزود مصادقة مهيأ في هذا النشر.',
  'guard.accessDenied.title': 'الوصول مقيّد',
  'guard.accessDenied.signInTitle': 'مطلوب تسجيل الدخول',
  'guard.accessDenied.signInDetail':
    'سجّل الدخول لفتح مساحة عمل الفرع. إنشاء حساب كافٍ ولا يتطلب موافقة داخلية.',
  'guard.accessDenied.backToWebsite': 'العودة إلى الموقع',

  // Error Boundaries
  'errorBoundary.route.title': 'حدث خطأ غير متوقع في هذه الشاشة',
  'errorBoundary.widget.title': 'تعذر تحميل هذا الجزء',
  'errorBoundary.description':
    'بقية المنصة تعمل بشكل طبيعي. يمكنك إعادة المحاولة أو العودة إلى النظرة العامة.',
  'errorBoundary.action.retry': 'إعادة المحاولة',
  'errorBoundary.action.overview': 'العودة للنظرة العامة',
  'errorBoundary.action.home': 'الذهاب للصفحة الرئيسية',
  'errorBoundary.detailsLabel': 'مرجع الخطأ',

  // Common UI
  'common.loading': 'جاري التحميل…',
  'common.search': 'بحث…',
  'common.cancel': 'إلغاء',
  'common.save': 'حفظ',
  'common.create': 'إنشاء',
  'common.delete': 'حذف',
  'common.archive': 'أرشفة',
  'common.restore': 'استعادة',
  'common.refresh': 'تحديث',
  'common.allCommittees': 'جميع اللجان',

  // Tasks Feature
  'tasks.title': 'إدارة المهام',
  'tasks.subtitle': 'تنسيق مخرجات اللجان والمواعيد النهائية ومراجعات التسليم.',
  'tasks.action.newTask': 'مهمة جديدة',
  'tasks.status.todo': 'قيد الانتظار',
  'tasks.status.in_progress': 'قيد التنفيذ',
  'tasks.status.in_review': 'قيد المراجعة',
  'tasks.status.approved': 'مكتملة',
  'tasks.status.rejected': 'تحتاج تعديل',
  'tasks.empty': 'لا توجد مهام مطابقة لعوامل التصفية الحالية.',

  // Members Feature
  'members.title': 'دليل الأعضاء',
  'members.subtitle': 'إدارة أعضاء الفرع وتوزيع اللجان وحالة الحسابات.',
  'members.action.addMember': 'إضافة عضو',
  'members.action.refreshDirectory': 'تحديث الدليل',
  'members.empty': 'لا يوجد أعضاء مطابقون لعوامل التصفية الحالية.',

  // Committees
  'committees.title': 'اللجان والقيادة',
  'committees.action.create': 'إنشاء لجنة',
  'committees.searchPlaceholder': 'ابحث عن لجنة بالاسم أو الرمز أو الوصف…',
  'committees.action.refreshCommittees': 'تحديث اللجان',
  'committees.action.refreshDirectory': 'تحديث الدليل',

  // Season Planner
  'seasonPlanner.title': 'مخطط الموسم',
  'seasonPlanner.action.add': 'إضافة محطة / فعالية',
  'seasonPlanner.action.copyPlan': 'نسخ الخطة المرجعية',

  // Website CMS
  'cms.title': 'محتوى الموقع العام',
  'cms.subtitle': 'النصوص والكتل والروابط والصور الخاصة بالموقع العام. الحفظ يحدّث المسودة والنشر ينقلها للموقع المباشر.',
  'cms.action.saveDraft': 'حفظ المسودة',
  'cms.action.publish': 'نشر الصفحة المباشرة',
  'cms.action.discard': 'تجاهل المسودة',
  'cms.status.synced': 'الصفحة المباشرة تطابق المسودة',
  'cms.notePlaceholder': 'ملخص التعديل (اختياري)',

  // Rewards & Discipline
  'rewards.title': 'المكافآت والإنذارات',
  'rewards.tab.policy': 'مصفوفة الصلاحيات',
  'rewards.searchPlaceholder': 'ابحث بالعضو أو المُصدر أو السبب…',

  // KPI & Analytics
  'kpi.title': 'مؤشرات الأداء والتحليلات التنظيمية',
  'kpi.targets.title': 'أهداف مؤشرات الموسم',
  'kpi.targets.subtitle': 'الأهداف القابلة للقياس والنتائج الفعلية المزامنة مع قاعدة البيانات.',
  'kpi.targets.empty': 'لم يتم تسجيل أهداف مؤشرات أداء بعد.',
  'kpi.targets.action.save': 'حفظ الهدف',
  'kpi.targets.field.season': 'الموسم',
  'kpi.targets.field.metric': 'المؤشر',
  'kpi.targets.field.target': 'المستهدف',
  'kpi.targets.field.actual': 'الفعلي (اختياري)',

  // Audit Trail
  'audit.title': 'حوكمة الفرع وسجل التدقيق',
  'audit.searchPlaceholder': 'ابحث في سجل التدقيق بالفاعل أو الإجراء أو التفاصيل…',
  'audit.filter.allDomains': 'جميع المجالات',

  // Settings & Backups
  'settings.title': 'إعدادات المنصة والنسخ الاحتياطي',
  'settings.subtitle': 'إدارة التخزين المحلي والنسخ الاحتياطي واستعادة ملفات JSON وتخصيص المظهر.',
};

export const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = {
  en: EN_DICTIONARY,
  ar: AR_DICTIONARY,
};

export function getDirectionForLocale(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

export function translateKey(
  locale: Locale,
  key: TranslationKey | string,
  fallback?: string,
): string {
  const dict = DICTIONARIES[locale] ?? EN_DICTIONARY;
  if (key in dict) {
    return dict[key as TranslationKey];
  }
  if (key in EN_DICTIONARY) {
    return EN_DICTIONARY[key as TranslationKey];
  }
  return fallback ?? key;
}
