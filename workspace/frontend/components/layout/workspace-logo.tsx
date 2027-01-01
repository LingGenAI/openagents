'use client';

import { useState } from 'react';
import Image from 'next/image';
import { workspaceLogoUrl } from '@/lib/workspace-logo';
import type { Workspace } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * The workspace's mark: its own logo when an admin set one, else the
 * OpenAgents mark (black on light, white on dark). Fills its parent, which
 * gives the size. A logo that fails to load falls back to the default mark.
 */
export function WorkspaceLogo({ workspace, size = 20, className }: {
  workspace: Pick<Workspace, 'workspaceId' | 'settings'> | null | undefined;
  /** Pixel size the default mark is requested at. */
  size?: number;
  className?: string;
}) {
  const url = workspaceLogoUrl(workspace);
  const [failed, setFailed] = useState<string | null>(null);
  if (url && failed !== url) {
    return (
      // A plain img: the picture is already small and comes from the API, not from this site.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt="" data-workspace-logo="custom" onError={() => setFailed(url)} className={cn('size-full rounded-[22%] object-contain', className)} />
    );
  }
  return (
    // The default mark is the brand tile: full-bleed and legible at the small
    // sizes the sidebar and the list rows use (a mono mark read as too small
    // at 20px). Rounded like a custom workspace logo would be.
    <Image src="/logo-icon.png" alt="" width={size} height={size} data-workspace-logo="default" className={cn('size-full rounded-[22%] object-cover', className)} />
  );
}
