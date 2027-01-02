# Pet Center image folders

## Read this first (every worker and AI)

Any page or design change that shows a site picture **must give that picture its own folder and list it in this file**, in the same format as below. Never point a page at an image file name.

1. **Create the folder** in `adopt/assets/images/folders/` on `main` (`assets/images/folders/` on `adopt-deploy`). Name it `page-spot` in lowercase with hyphens, for example `services-page-top-banner`.
2. **One folder per spot.** Two pages or two spots never share a folder, even if they start with the same picture. (The same item shown on several pages, such as a blog article's card, keeps one folder.)
3. **Add `_where-this-shows.txt`** inside it: one line saying which page and which spot. Git does not keep empty folders without it.
4. **Reference the short address:** `/media/services-page-top-banner`. Never put `assets/images/folders/` or a file name in a page; that path is blocked to visitors. This works in `<img src>`, CSS `url()` and JavaScript.
5. **Plan for an empty folder.** It returns "not found", so the spot needs a background colour, gradient or fallback.
6. **Add a row to this file** under the section for the page the picture is on (Home, pet pages, Blog, and so on). Add a new section for a new page. Update the copy on both `main` and `adopt-deploy`.
7. **Change the `?v=` number** of any CSS or JS file you edit. Dark mode CSS that matches a picture by `[style*="..."]` must match the folder name.

Not covered: the logo and tab icon, and data pictures (pet photos, testimonial pictures, chat files, admin profile photos).

## How to add a picture

1. Open the folder named for the spot.
2. Delete the old picture, if there is one.
3. Add your picture with any file name: JPG, JPEG, PNG, GIF, WEBP, AVIF or SVG. iPhone HEIC files will not show.

Keep one picture per folder. If there are several, the most recently changed file wins. The live site is published from `adopt-deploy`, so a picture must be on that branch (or uploaded to the server) to appear. Wide landscape pictures suit the banners.

## Home page (all languages)

| Folder | Where the picture shows | Picture on 1 Jan 2027 |
| --- | --- | --- |
| home-top-background | Large photo behind the main heading | Yes |
| home-slide-1-payments | Sliding banner 1: payments | Yes |
| home-slide-2-shipping | Sliding banner 2: shipping | Yes |
| home-slide-3-foster | Sliding banner 3: foster | Yes |
| home-slide-4-health-guarantee | Sliding banner 4: health guarantee | Yes |
| home-slide-5-starter-kit | Sliding banner 5: starter kit | Yes |
| home-slide-6-support | Sliding banner 6: support | Yes |
| home-path-adopt | Adopt | Yes |
| home-path-shop | Shop | Yes |
| home-path-rehome | Rehome | Yes |
| home-why-adopt | We don’t just hand over a pet. | Yes |
| home-species-dogs | Dogs | Yes |
| home-species-cats | Cats | Yes |
| home-species-birds | Birds | Yes |
| home-species-reptiles | Reptiles | Yes |
| home-species-small-mammals | Small Mammals | Yes |
| home-team | Animal people, | Yes |
| home-gallery-1 | Store interior | Yes |
| home-gallery-2 | Store counter | Yes |
| home-gallery-3 | Pet beds and toys | Yes |
| home-gallery-4 | Pet Center stall | Yes |
| home-gallery-5 | Store aisle | Yes |
| home-involved-foster | Foster | Yes |
| home-involved-volunteer | Volunteer &amp; events | Yes |
| home-involved-sponsor | Sponsor a pet | Yes |
| home-closing-banner | Pet Center delivery van | Yes |

## Pet pages

| Folder | Where the picture shows | Picture on 1 Jan 2027 |
| --- | --- | --- |
| pets-page-top-banner | All Pets page (/pets/): behind the heading | Empty |
| pets-card-dogs | All Pets page: Dogs card | Empty |
| pets-card-cats | All Pets page: Cats card | Empty |
| pets-card-birds | All Pets page: Birds card | Empty |
| pets-card-reptiles | All Pets page: Reptiles card | Empty |
| pets-card-small-mammals | All Pets page: Small Mammals card | Empty |
| pets-card-livestocks | All Pets page: Livestocks card | Empty |
| pets-card-aquariums | All Pets page: Aquariums card | Empty |
| dogs-page-top-banner | Dogs page: behind the heading | Empty |
| cats-page-top-banner | Cats page: behind the heading | Yes |
| birds-page-top-banner | Birds page: behind the heading | Yes |
| reptiles-page-top-banner | Reptiles page: behind the heading | Yes |
| small-mammals-page-top-banner | Small Mammals page: behind the heading | Yes |
| livestocks-page-top-banner | Livestocks page: behind the heading | Empty |
| aquariums-page-top-banner | Aquariums page: behind the heading | Empty |
| pet-details-top-banner | Single pet page (/pets/detail/): top banner | Empty |

## Blog pages

Each article folder fills the article's card on the Blog page and the banner on the article itself. Articles 1 to 4 also appear as cards on the Home page.

| Folder | Where the picture shows | Picture on 1 Jan 2027 |
| --- | --- | --- |
| blog-page-top-banner | Blog page: behind the heading | Yes |
| blog-article-default-banner | Article page: fallback banner, rarely seen | Empty |
| blog-01-first-time-adopters-bringing | First-Time Adopter's Guide | Yes |
| blog-02-pet-proofing-home-room | Pet-Proofing Your Home | Yes |
| blog-03-first-30-days-building | The First 30 Days | Yes |
| blog-04-should-really-feed-pet | What Should You Really Feed Your Pet? | Yes |
| blog-05-pets-first-vet-visit | Your New Pet's First Vet Visit | Empty |
| blog-06-adopting-exotic-pet-should | Adopting an Exotic Pet | Empty |
| blog-07-positive-reinforcement-101-training | Positive Reinforcement 101 | Empty |
| blog-08-small-mammals-as-pets | Small Mammals as Pets | Empty |
| blog-09-adopting-senior-pet-older | Adopting a Senior Pet | Empty |
| blog-10-introducing-pet-resident-cat | Introducing a New Pet to Your Resident Cat or Dog | Empty |
| blog-11-understanding-pet-anxiety-signs | Understanding Pet Anxiety | Empty |
| blog-12-5-things-no-one | 5 Things No One Tells You Before Adopting a Cat | Empty |

## Used across pages

| Folder | Where the picture shows | Picture on 1 Jan 2027 |
| --- | --- | --- |
| pet-no-photo | Anywhere a pet has no photo of its own | Yes |

## How it works

`media.php` and one rule in `.htaccess` send the picture in the folder when a page asks for `/media/<folder>` (`server.js` does the same for local Node previews). Visitors never see the folder path or file name. Any picture a page shows can still be saved by a visitor, as on every website, so never put a private picture in these folders. Opening a page straight from your computer's disk does not show folder pictures.

## Private files

The root `.htaccess` refuses visitors access to logs, notes (`.md`), hidden files such as `.env`, form uploads and temporary data. Keep new private files in one of those places, and never commit passwords or API keys: the repository can be read by whoever has access to it.
