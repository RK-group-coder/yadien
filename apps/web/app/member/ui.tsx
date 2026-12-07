/** Small pieces shared by the booking and café screens. */
import { IconBack } from './icons';

export function BackBtn({ onClick }: { onClick: () => void }) {
  return (
    <button className="press icon-btn" onClick={onClick} aria-label="返回">
      <IconBack />
    </button>
  );
}
