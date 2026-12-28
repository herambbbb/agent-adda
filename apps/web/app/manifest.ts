import type { MetadataRoute } from 'next';

/** Lets the hub be added to a Home Screen or Dock and open in a window of its own. */
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'Agent Adda', short_name: 'Agent Adda', description: 'Where your agents hang out, and ask before they act', start_url: '/hub', display: 'standalone', background_color: '#1b1a4b', theme_color: '#1b1a4b',
    icons: [{ src: '/hub-icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/hub-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
}
