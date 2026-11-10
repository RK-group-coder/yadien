import { notFound } from 'next/navigation';
import SplashPreview from './SplashPreview';
export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <SplashPreview />;
}
