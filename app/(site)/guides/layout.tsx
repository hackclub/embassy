import theme from '@/app/embassyTheme.module.css';

export default function GuidesLayout({ children }: { children: React.ReactNode }) {
	return <div className={`${theme.palette} ${theme.paper}`}>{children}</div>;
}
