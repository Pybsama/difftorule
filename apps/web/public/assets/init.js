import "./motion/motion.js";
import "./moments/moments.js";
import fx from "./effects/fx.js";

if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  fx.setClock(0);
  fx.mountAll(document).then(controllers => controllers.forEach(controller => controller?.pause()));
}
