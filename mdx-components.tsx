import type { MDXComponents } from 'mdx/types';
import {
	DocHeading,
	DocSubheading,
	Do,
	Dont,
	Pictures,
	Reason
} from '@/app/(site)/docs/DocSections';
import Medals from '@/app/(site)/docs/Medals';
import { markdownParts } from '@/components/guides/markdownParts';

const parts = {
	...markdownParts,
	h2: DocHeading,
	h3: DocSubheading,
	Do,
	Dont,
	Medals,
	Pictures,
	Reason
} as MDXComponents;

export function useMDXComponents(): MDXComponents {
	return parts;
}
