import { useProfile } from '@/hooks/useProfile';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { PageHeader, pageCardClassName } from '@/components/shared/PageHeader';
import { GraduationCap, Loader2 } from 'lucide-react';
import { nameInitials } from '@/lib/display-name';

export function IdCardPage() {
  const { data: profile, isLoading, error } = useProfile();
  if (isLoading) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  if (!profile) return <div className="p-6 text-center" role="alert">{error?.message ?? 'Profile not available'}</div>;
  const rows: [string, string][] = [
    ['Faculty', profile.faculty ?? 'Not set'],
    ['Semester', profile.semester ? String(profile.semester) : 'Not set'],
    ['Class ID', profile.class_id ?? 'Not set'],
    ['Reg Number', profile.reg_number ?? 'Not set'],
    ['Blood Group', profile.blood_group ?? 'Not set'],
    ['Email', profile.email ?? 'Not set'],
  ];
  return (
    <div className="p-4 pb-24 md:p-6">
      <PageHeader icon={GraduationCap} title="Campus ID" description="Your student identity card" className="mb-6" />
      <section className={`${pageCardClassName} mx-auto max-w-md space-y-5 p-6`} aria-label="Campus ID card">
        <div className="flex items-center gap-4">
          <Avatar className="h-20 w-20">
            <AvatarImage src={profile.avatar_url || undefined} alt={profile.name} />
            <AvatarFallback className="bg-primary/10 text-xl font-bold text-primary">{nameInitials(profile.name, 'U')}</AvatarFallback>
          </Avatar>
          <div>
            <h2 className="text-xl font-bold">{profile.name}</h2>
            <p className="text-sm text-muted-foreground">{profile.username ? `@${profile.username}` : 'Campus Duty student'}</p>
            {(profile as any).headline && <p className="text-sm">{(profile as any).headline}</p>}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-4">
          {rows.map(([label, value]) => (
            <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  );
}
export default IdCardPage;
