import "./env";
import { repository } from "../lib/database";
import { publicDemoEnabled } from "../lib/public-demo/mode";
import { seedDemo } from "../lib/public-demo/reports";

const publicDemo = publicDemoEnabled();
seedDemo(repository(), publicDemo);
console.log(publicDemo ? "Read-only public demo fixtures ready." : "Burgas demo reports ready.");
