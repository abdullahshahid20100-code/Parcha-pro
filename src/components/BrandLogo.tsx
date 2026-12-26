const LOGO_SRC = '/src/assets/images/parchapro_logo_1798281429436.jpg';

interface BrandLogoProps {
  size?: 'sm' | 'md';
  showSubtitle?: boolean;
}

export function BrandLogo({ size = 'md', showSubtitle = false }: BrandLogoProps) {
  const imgClass = size === 'sm' ? 'w-7 h-7 rounded-md' : 'w-8 h-8 rounded-lg';

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0">
      <img
        src={LOGO_SRC}
        alt="ParchaPro logo"
        className={`${imgClass} object-cover shrink-0 bg-[#14532D]`}
      />
      <span className="flex flex-col leading-none text-left">
        <span
          className={`${
            size === 'sm' ? 'text-[15px]' : 'text-[17px]'
          } font-bold tracking-tight text-slate-900 whitespace-nowrap`}
        >
          Parcha<span className="text-[#14532D]">Pro</span>
        </span>
        {showSubtitle && (
          <span className="text-[10px] font-medium text-slate-500 mt-0.5 whitespace-nowrap">
            Auto Paper Maker
          </span>
        )}
      </span>
    </span>
  );
}
