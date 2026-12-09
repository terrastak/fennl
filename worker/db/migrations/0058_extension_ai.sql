-- What Fennl's browser button does with a page that needs an AI import (U55 part 5, owner's
-- choices 2026-12-09): null is ask first, else "always" or "never". Changed in Settings › Recipes.
ALTER TABLE `user` ADD `extension_ai` text;
