import { notFound } from 'next/navigation';
import Editor from './Editor';

export const metadata = { title: 'Athens｜Puck 本機編輯器', robots: { index: false, follow: false } };

export default function Page() {
  // No unauthenticated publishing surface on deployed member sites.
  if (process.env.NODE_ENV !== 'development') notFound();
  return <Editor />;
}
