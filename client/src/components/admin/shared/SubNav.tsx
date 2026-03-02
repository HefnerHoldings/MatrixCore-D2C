interface SubNavItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
}

interface SubNavProps {
  items: SubNavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  className?: string;
}

export function SubNav({ items, activeKey, onSelect, className = "" }: SubNavProps) {
  return (
    <div className={`flex items-center gap-0.5 bg-stone-100 p-0.5 border border-stone-200/60 ${className}`}>
      {items.map((item) => (
        <button
          key={item.key}
          onClick={() => onSelect(item.key)}
          className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium transition-all ${
            activeKey === item.key
              ? "bg-white text-stone-900 shadow-sm border border-stone-200/80"
              : "text-stone-500 hover:text-stone-700"
          }`}
          data-testid={`subnav-${item.key}`}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  );
}
