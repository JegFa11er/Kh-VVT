import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  Boxes,
  Brush,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Clock3,
  Cloud,
  Compass,
  DoorOpen,
  Eye,
  EyeOff,
  FileText,
  Flame,
  Folder,
  FolderOpen,
  Globe2,
  Hand,
  Heart,
  HelpCircle,
  Image,
  Info,
  Lightbulb,
  Link,
  Lock,
  Map,
  MessageCircle,
  Minus,
  MoreHorizontal,
  Package,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Ruler,
  Search,
  Settings,
  Shield,
  Skull,
  Sparkles,
  Square,
  Swords,
  Target,
  Trash2,
  Triangle,
  UserRound,
  UsersRound,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";

const ICONS = {
  activity: Activity,
  alert: AlertTriangle,
  archive: Archive,
  arrow: ArrowUpRight,
  "arrow-left-right": ArrowLeftRight,
  "arrow-down": ArrowDown,
  book: BookOpen,
  "book-open": BookOpen,
  boxes: Boxes,
  brush: Brush,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "chevron-up": ChevronUp,
  circle: Circle,
  help: HelpCircle,
  clock: Clock3,
  cloud: Cloud,
  compass: Compass,
  door: DoorOpen,
  eye: Eye,
  "eye-off": EyeOff,
  file: FileText,
  flame: Flame,
  folder: Folder,
  "folder-open": FolderOpen,
  globe: Globe2,
  hand: Hand,
  heart: Heart,
  image: Image,
  info: Info,
  light: Lightbulb,
  link: Link,
  lock: Lock,
  map: Map,
  chat: MessageCircle,
  minus: Minus,
  more: MoreHorizontal,
  package: Package,
  pencil: Pencil,
  pin: Pin,
  plus: Plus,
  reaction: RotateCcw,
  ruler: Ruler,
  search: Search,
  settings: Settings,
  shield: Shield,
  skull: Skull,
  sparkles: Sparkles,
  square: Square,
  swords: Swords,
  target: Target,
  trash: Trash2,
  triangle: Triangle,
  user: UserRound,
  users: UsersRound,
  wand: WandSparkles,
  close: X,
  zap: Zap,
};

// Old UI glyph values are retained as identifiers in some data tables; resolve
// them to the same monochrome icon set instead of rendering emoji glyphs.
const GLYPH_ALIASES = {
  "👤": "user", "🧙": "user", "👹": "skull", "💬": "chat", "⚔️": "swords",
  "🗺️": "map", "🗺": "map", "💼": "package", "📖": "book", "📚": "book",
  "🌙": "clock", "🎮": "settings", "👣": "arrow", "💪": "activity", "🗣️": "chat",
  "⚙️": "settings", "⚙": "settings", "🔲": "square", "📐": "ruler", "📏": "ruler",
  "✏️": "pencil", "🧱": "boxes", "👁️‍🗨️": "eye", "👁": "eye", "🎭": "eye-off",
  "🚪": "door", "🕵️": "eye-off", "🗑️": "trash", "🗑": "trash", "🎨": "brush",
  "🅰️": "file", "🎯": "target", "💥": "activity", "🌀": "activity", "🔺": "triangle",
  "💡": "light", "🌓": "eye", "☁️": "cloud", "🎲": "d20", "🛡️": "shield",
  "🛡": "shield", "🔒": "lock", "🔐": "lock", "📁": "folder", "📂": "folder-open",
  "📄": "file", "📌": "pin", "🌐": "globe", "👥": "users", "🖼": "image",
  "🖼️": "image", "💀": "skull", "🔥": "flame", "😱": "activity", "💚": "heart",
  "⚠️": "alert", "⚡": "zap", "✨": "sparkles", "✦": "sparkles", "☠️": "skull",
  "🏃": "arrow", "⛓️": "lock", "🧊": "square", "🩹": "plus", "🩸": "activity",
  "🛌": "user", "🪢": "lock", "🧪": "activity", "🏅": "check", "🧬": "activity",
  "🌟": "sparkles", "🌿": "sparkles", "🎁": "package", "🔍": "search", "💔": "heart",
  "🧘": "user", "🏕️": "cloud", "🧹": "trash", "💾": "check", "📜": "file",
  "🗂️": "folder", "👁️": "eye", "👁️‍🗨": "eye", "🙈": "eye-off", "🙉": "eye-off",
  "🤕": "activity", "😵": "activity", "🪆": "users", "😩": "activity", "😍": "heart",
  "😪": "clock", "🫣": "eye-off", "🤢": "activity", "🐌": "clock", "💫": "sparkles",
  "😴": "clock", "🧛": "user", "🎒": "package", "🪄": "wand", "🧍": "user",
};

const CONDITION_ICONS = {
  blinded: "eye-off", clumsy: "activity", confused: "activity", controlled: "users",
  dazzled: "sparkles", dead: "skull", deafened: "activity", doomed: "skull",
  drained: "activity", dying: "heart", encumbered: "package", enfeebled: "activity",
  fascinated: "sparkles", fatigued: "clock", fleeing: "arrow", frightened: "alert",
  grabbed: "hand", immobilized: "lock", "off-guard": "shield", paralyzed: "square",
  "persistent-damage": "flame", petrified: "boxes", prone: "arrow-down", quickened: "zap",
  restrained: "lock", sickened: "activity", slowed: "clock", stunned: "sparkles",
  stupefied: "activity", unconscious: "clock", wounded: "heart",
};

function SpecialGlyph({ name, size }) {
  if (["action-1", "action-2", "action-3", "action-free"].includes(name)) {
    const count = name === "action-1" ? 1 : name === "action-2" ? 2 : name === "action-3" ? 3 : 1;
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => {
          const x = 12 + (index - (count - 1) / 2) * 7;
          return <path key={index} d={`M ${x} 4 L ${x + 4} 12 L ${x} 20 L ${x - 4} 12 Z`} fill={name === "action-free" ? "none" : "currentColor"} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />;
        })}
      </svg>
    );
  }
  if (name === "action-reaction") {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 7v5h-5M4.8 9A8 8 0 0 1 19 6l1 1M4 17v-5h5m10.2 3A8 8 0 0 1 5 18l-1-1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  }
  if (name === "d20") {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m12 2 9 6.5-3.4 11H6.4L3 8.5 12 2Z M3 8.5l9 3.8 9-3.8M12 2v10.3m-5.6 7.2L12 12.3l5.6 7.2M3 8.5l7.2-.2L12 2m9 6.5-7.2-.2L12 2" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" /></svg>;
  }
  if (name === "bam-effect-d20") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="bam-effect-d20-gradient" x1="2" y1="20" x2="22" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0.48" stopColor="#d64545" />
            <stop offset="0.52" stopColor="#4caf70" />
          </linearGradient>
        </defs>
        <path d="m12 2 9 6.5-3.4 11H6.4L3 8.5 12 2Z" fill="url(#bam-effect-d20-gradient)" stroke="#e8ecf3" strokeWidth="1.25" strokeLinejoin="round" />
        <path d="M3 8.5 12 12.3l9-3.8M12 2v10.3m-5.6 7.2L12 12.3l5.6 7.2" stroke="#f4f5f7" strokeWidth="1.1" strokeLinejoin="round" />
      </svg>
    );
  }
  return null;
}

export default function UiIcon({ name, size = 16, className = "", strokeWidth = 1.75, ...props }) {
  const resolvedName = CONDITION_ICONS[name] || GLYPH_ALIASES[name] || name;
  if (["action-1", "action-2", "action-3", "action-free", "action-reaction", "d20", "bam-effect-d20"].includes(resolvedName)) {
    return <span className={"ui-icon " + className} style={{ width: size, height: size }} {...props}><SpecialGlyph name={resolvedName} size={size} /></span>;
  }
  const Icon = ICONS[resolvedName] || Circle;
  return <Icon className={"ui-icon " + className} size={size} strokeWidth={strokeWidth} color="currentColor" aria-hidden="true" {...props} />;
}
