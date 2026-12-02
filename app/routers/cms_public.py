"""Public, read-only website content.

Every answer comes from core/public_cache.py (built once, handed to every visitor from memory), so the
number of visitors no longer decides the number of database queries.

  GET /cms/bootstrap   everything the website needs in ONE request (the site uses this on arrival)
  GET /cms/<name>      the same pieces one by one (still used by the CMS after a save, and by older sites)
"""
import time

from fastapi import APIRouter, Request
from pydantic import TypeAdapter
from sqlalchemy.orm import joinedload

from core.job_window import is_job_live, next_transition
from core.public_cache import Bundle, Entry, dump_list, get_cached, make_entry, respond
from db.session import SessionLocal
from models.blog_post import BlogPost
from models.business_unit import BusinessUnit
from models.country_showcase import CountryShowcase
from models.hero_slide import HeroSlide
from models.job_posting import JobPosting
from models.media_asset import MediaAsset
from models.product import Product
from models.site_settings import SiteSettings
from models.team_member import TeamMember
from schemas.blog_post import BlogPostOut
from schemas.business_unit import BusinessUnitOut
from schemas.country_showcase import CountryShowcaseOut
from schemas.hero_slide import HeroSlideOut
from schemas.job_posting import JobPostingOut
from schemas.media import MediaAssetOut
from schemas.product import ProductOut
from schemas.settings import SiteSettingsOut
from schemas.team_member import TeamMemberOut

router = APIRouter(prefix="/cms", tags=["cms-public"])

_HERO = TypeAdapter(list[HeroSlideOut])
_UNITS = TypeAdapter(list[BusinessUnitOut])
_PRODUCTS = TypeAdapter(list[ProductOut])
_TEAM = TypeAdapter(list[TeamMemberOut])
_BLOG = TypeAdapter(list[BlogPostOut])
_JOBS = TypeAdapter(list[JobPostingOut])
_SHOWCASES = TypeAdapter(list[CountryShowcaseOut])
_MEDIA = TypeAdapter(list[MediaAssetOut])

# name in the /cms/bootstrap answer  ->  name of the single endpoint (kept for the CMS and older builds of the site)
_PARTS = {
    "settings": "settings",
    "heroSlides": "hero-slides",
    "businessUnits": "business-units",
    "products": "products",
    "teamMembers": "team",
    "blogPosts": "blog-posts",
    "jobPostings": "jobs",
    "countryShowcases": "country-showcases",
    "mediaLibrary": "media",
}


def _build_bundle() -> Bundle:
    db = SessionLocal()
    try:
        settings = db.query(SiteSettings).first()
        if not settings:
            settings = SiteSettings()
            db.add(settings)
            db.commit()
            db.refresh(settings)
        all_jobs = db.query(JobPosting).all()
        raw = {
            "settings": SiteSettingsOut.model_validate(settings).model_dump_json(by_alias=True).encode(),
            "heroSlides": dump_list(_HERO, db.query(HeroSlide).order_by(HeroSlide.order).all()),
            "businessUnits": dump_list(
                _UNITS, db.query(BusinessUnit).options(joinedload(BusinessUnit.sub_lines)).order_by(BusinessUnit.order).all()
            ),
            "products": dump_list(_PRODUCTS, db.query(Product).all()),
            "teamMembers": dump_list(_TEAM, db.query(TeamMember).order_by(TeamMember.order).all()),
            "blogPosts": dump_list(_BLOG, db.query(BlogPost).order_by(BlogPost.published_at.desc()).all()),
            # Only roles inside their open/close window reach the public site.
            "jobPostings": dump_list(_JOBS, [j for j in all_jobs if is_job_live(j)]),
            "countryShowcases": dump_list(_SHOWCASES, db.query(CountryShowcase).order_by(CountryShowcase.order).all()),
            "mediaLibrary": dump_list(_MEDIA, db.query(MediaAsset).all()),
        }
        flip = next_transition(all_jobs)  # never keep the job list past the moment a role opens or closes
        valid_until = flip.timestamp() if flip else None
    finally:
        db.close()

    parts = {name: make_entry(body, valid_until=valid_until) for name, body in raw.items()}
    joined = b"{" + b",".join(b'"' + name.encode() + b'":' + body for name, body in raw.items()) + b"}"
    parts["bootstrap"] = make_entry(joined, valid_until=valid_until)
    first = parts["bootstrap"]
    return Bundle(parts=parts, built_at=first.built_at, fresh_until=first.fresh_until)


async def _serve(request: Request, part: str):
    bundle: Bundle = await get_cached("bundle", _build_bundle)
    return respond(request, bundle.parts[part])


@router.get("/bootstrap")
async def get_bootstrap(request: Request):
    return await _serve(request, "bootstrap")


def _register(part: str, path: str) -> None:
    async def handler(request: Request):
        return await _serve(request, part)

    handler.__name__ = f"get_{part}"
    router.add_api_route(f"/{path}", handler, methods=["GET"])


for _part, _path in _PARTS.items():
    _register(_part, _path)
