import { redirect } from 'next/navigation';

/** The hub asks whoever is not signed in to sign in. */
export default function Home() {
  redirect('/hub');
}
