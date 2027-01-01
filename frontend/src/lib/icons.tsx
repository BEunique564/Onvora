import {
  Armchair,
  Boxes,
  Briefcase,
  Building2,
  Code2,
  Factory,
  Laptop,
  Megaphone,
  Package,
  PenLine,
  ShieldCheck,
  Shirt,
  Sparkles,
  Truck,
  Wind,
  Zap,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  Armchair,
  Laptop,
  Building2,
  Zap,
  Factory,
  Package,
  Truck,
  Code2,
  Briefcase,
  Megaphone,
  Sparkles,
  ShieldCheck,
  Wind,
  Shirt,
  PenLine,
};

export function CategoryIcon({ name, className }: { name?: string | null; className?: string }) {
  const Icon = (name && ICONS[name]) || Boxes;
  return <Icon className={className} aria-hidden />;
}
