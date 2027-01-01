"""Idempotent demo seed for ONVORA.

Everything created here is clearly labelled demo data. Run with:

    python -m app.seed

The script is safe to re-run: if the demo admin account already exists it exits
without changing data. Use ``--reset-demo`` only on a disposable database.
"""

from __future__ import annotations

import argparse
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.security import hash_password
from app.data.categories import category_seed_with_kind
from app.models.core import Category, MatchingWeightConfig, Organisation, User
from app.models.enums import AccountType, AdminScope
from app.models.vendor import SavedVendor
from app.schemas.core import (
    CatalogueItemIn,
    OrganisationCreate,
    RegisterIn,
    ServiceLocationIn,
    VendorCreate,
)
from app.schemas.procurement import (
    AwardIn,
    InvoiceCreateIn,
    PaymentRecordIn,
    QuotationCreate,
    QuotationItemIn,
    RequestCreate,
    RequestInviteIn,
    ReviewCreateIn,
    SpecIn,
)
from app.services import accounts, admin, awards, matching, quotations, requests
from app.services.access import AuthContext
from app.services.files import validate_upload

DEMO_PDF = (
    b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"
    b"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
    b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R>>endobj\n"
    b"4 0 obj<</Length 44>>stream\nBT /F1 12 Tf 20 70 Td (ONVORA demo document) Tj ET\nendstream endobj\n"
    b"trailer<</Root 1 0 R>>\n%%EOF\n"
)

DEMO_NOTE = "[DEMO DATA] "


def _category(db: Session, slug: str, seed: dict[str, Any]) -> Category:
    existing = db.execute(select(Category).where(Category.slug == slug)).scalar_one_or_none()
    if existing:
        return existing
    category = Category(
        slug=slug,
        name=seed["name"],
        description=seed.get("description"),
        icon=seed.get("icon"),
        default_unit=seed.get("default_unit"),
        spec_template=seed.get("spec_template") or [],
        sort_order=seed.get("sort_order", 100),
        is_active=True,
    )
    db.add(category)
    db.flush()
    return category


def seed_categories(db: Session) -> dict[str, Category]:
    by_slug: dict[str, Category] = {}
    for item in category_seed_with_kind():
        by_slug[item["slug"]] = _category(db, item["slug"], item)
    if not db.execute(select(MatchingWeightConfig).where(MatchingWeightConfig.scope_key == "default")).scalar_one_or_none():
        db.add(
            MatchingWeightConfig(
                scope_key="default",
                category_id=None,
                version=1,
                weights=dict(matching.DEFAULT_WEIGHTS),
            )
        )
    db.commit()
    return by_slug


def _register(db: Session, email: str, password: str, full_name: str, phone: str, account_type: str) -> User:
    session = accounts.register_user(
        db,
        RegisterIn(email=email, password=password, full_name=full_name, phone=phone, account_type=account_type),
        ip_address="127.0.0.1",
        user_agent="onvora-seed",
    )
    return session.user


def _create_admin(db: Session, email: str, password: str, full_name: str) -> User:
    existing = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if existing:
        return existing
    user = User(
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        phone="9000000001",
        account_type=AccountType.ADMIN,
        admin_scope=AdminScope.OWNER,
        is_active=True,
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _quote_payload(
    items: list[tuple[str, str, str, str]],
    *,
    tax_rate: str = "18",
    transport: str = "0",
    installation: str = "0",
    delivery_days: int = 14,
    warranty_months: int = 12,
    validity_days: int = 30,
    proposal: str = "",
    compliance: list[dict[str, str]] | None = None,
) -> QuotationCreate:
    return QuotationCreate(
        items=[QuotationItemIn(description=d, unit=u, quantity=Decimal(q), unit_price=Decimal(p)) for d, u, q, p in items],
        tax_rate=Decimal(tax_rate),
        transport_amount=Decimal(transport),
        installation_amount=Decimal(installation),
        other_charges_amount=Decimal("0"),
        delivery_days=delivery_days,
        warranty_months=warranty_months,
        warranty_terms=f"{warranty_months} months against manufacturing defects (demo terms).",
        payment_terms="50% advance, 50% on delivery (demo terms).",
        technical_proposal=DEMO_NOTE + proposal,
        validity_until=(datetime.now(UTC) + timedelta(days=validity_days)).date(),
        spec_compliance=compliance or [],
        currency="INR",
    )


def seed_demo(db: Session, *, password: str | None = None, log: bool = True) -> dict[str, Any]:
    settings = get_settings()
    password = password or settings.demo_seed_password
    admin_email = "admin@demo.onvora.app"
    existing = db.execute(select(User).where(User.email == admin_email)).scalar_one_or_none()
    if existing and db.execute(select(Organisation.id).limit(1)).first():
        return {"seeded": False, "reason": "demo data already present", "password": None}

    cats = seed_categories(db)
    now = datetime.now(UTC)
    today = now.date()

    # ------------------------------------------------------------------ accounts
    admin_user = _create_admin(db, admin_email, password, "Aarav Mehta (ONVORA Demo Admin)")
    buyer_user = _register(db, "buyer@demo.onvora.app", password, "Priya Sharma", "9876543210", "buyer")
    buyer2_user = _register(db, "buyer2@demo.onvora.app", password, "Rohan Iyer", "9876543211", "buyer")
    vendor_user = _register(db, "vendor@demo.onvora.app", password, "Kabir Singh", "9876543212", "vendor")
    vendor2_user = _register(db, "vendor2@demo.onvora.app", password, "Ananya Rao", "9876543213", "vendor")
    vendor3_user = _register(db, "vendor3@demo.onvora.app", password, "Meera Nair", "9876543214", "vendor")

    buyer_auth = AuthContext(user=buyer_user, ip_address="127.0.0.1", user_agent="onvora-seed")
    buyer2_auth = AuthContext(user=buyer2_user, ip_address="127.0.0.1", user_agent="onvora-seed")
    admin_auth = AuthContext(user=admin_user, ip_address="127.0.0.1", user_agent="onvora-seed")
    v1_auth = AuthContext(user=vendor_user, ip_address="127.0.0.1", user_agent="onvora-seed")
    v2_auth = AuthContext(user=vendor2_user, ip_address="127.0.0.1", user_agent="onvora-seed")
    v3_auth = AuthContext(user=vendor3_user, ip_address="127.0.0.1", user_agent="onvora-seed")

    org1 = accounts.create_organisation(
        db,
        buyer_auth,
        OrganisationCreate(
            name="Nova Retail Solutions Pvt Ltd (Demo)",
            legal_name="Nova Retail Solutions Private Limited",
            org_type="private_limited",
            industry="Retail",
            business_size="medium",
            gstin="27AAPFU0939F1ZV",
            pan="AAPFU0939F",
            description=DEMO_NOTE + "Mid-sized omnichannel retailer modernising its offices and stores.",
            address_line1="Demo House, 4th Floor, Nariman Point",
            city="Mumbai",
            district="Mumbai City",
            state="Maharashtra",
            pincode="400001",
            contact_name="Priya Sharma",
            contact_email="buyer@demo.onvora.app",
            contact_phone="9876543210",
            category_ids=[cats["office-furniture"].id, cats["it-hardware"].id, cats["stationery-supplies"].id],
            expected_needs="Office furniture, laptops and recurring office supplies (demo).",
        ),
    )
    org2 = accounts.create_organisation(
        db,
        buyer2_auth,
        OrganisationCreate(
            name="Orbit Logistics LLP (Demo)",
            legal_name="Orbit Logistics LLP",
            org_type="llp",
            industry="Logistics",
            business_size="small",
            pan="AABCU9603R",
            description=DEMO_NOTE + "Regional logistics operator (second buyer tenant for isolation demos).",
            address_line1="Demo Warehouse Road",
            city="Bengaluru",
            district="Bengaluru Urban",
            state="Karnataka",
            pincode="560001",
            contact_name="Rohan Iyer",
            contact_email="buyer2@demo.onvora.app",
            contact_phone="9876543211",
            category_ids=[cats["stationery-supplies"].id, cats["it-hardware"].id],
        ),
    )

    v1 = accounts.create_vendor(
        db,
        v1_auth,
        VendorCreate(
            legal_name="Kreate Office Systems Private Limited",
            display_name="Kreate Office Systems (Demo)",
            business_type="manufacturer",
            pan="AABCK1234F",
            description=DEMO_NOTE + "Ergonomic office furniture manufacturer serving Mumbai, Pune and Bengaluru.",
            years_experience=12,
            address_line1="Plot 21, Demo Industrial Estate",
            city="Pune",
            district="Pune",
            state="Maharashtra",
            pincode="411001",
            contact_name="Kabir Singh",
            contact_email="vendor@demo.onvora.app",
            contact_phone="9876543212",
            delivery_capabilities="Own fleet; 7-21 day delivery across Maharashtra and Karnataka.",
            installation_capabilities="On-site assembly and ergonomic setup included on bulk orders.",
            warranty_support="Up to 5 year warranty on chair mechanisms and desk frames.",
            pricing_note="Indicative prices for demo; final quotation depends on quantity and specification.",
            category_ids=[cats["office-furniture"].id, cats["it-hardware"].id],
            primary_category_id=cats["office-furniture"].id,
            service_locations=[
                ServiceLocationIn(state="Maharashtra", city="Mumbai", country="IN"),
                ServiceLocationIn(state="Maharashtra", city="Pune", country="IN"),
                ServiceLocationIn(state="Karnataka", city="Bengaluru", country="IN"),
            ],
        ),
    )
    v2 = accounts.create_vendor(
        db,
        v2_auth,
        VendorCreate(
            legal_name="TechNest Devices Private Limited",
            display_name="TechNest Devices (Demo)",
            business_type="distributor",
            pan="AABCT5678L",
            description=DEMO_NOTE + "Enterprise laptop and IT hardware distributor.",
            years_experience=8,
            address_line1="Tower B, Demo Tech Park",
            city="Bengaluru",
            district="Bengaluru Urban",
            state="Karnataka",
            pincode="560001",
            contact_name="Ananya Rao",
            contact_email="vendor2@demo.onvora.app",
            contact_phone="9876543213",
            delivery_capabilities="Pan-India delivery in 10-18 days.",
            installation_capabilities="Imaging, asset tagging and on-site deployment.",
            warranty_support="OEM warranty plus optional 3 year onsite support.",
            pricing_note="Indicative prices for demo; GST extra as applicable.",
            category_ids=[cats["it-hardware"].id, cats["stationery-supplies"].id],
            primary_category_id=cats["it-hardware"].id,
            service_locations=[
                ServiceLocationIn(state="Karnataka", city="Bengaluru", country="IN"),
                ServiceLocationIn(state="Maharashtra", city="Mumbai", country="IN"),
            ],
        ),
    )
    v3 = accounts.create_vendor(
        db,
        v3_auth,
        VendorCreate(
            legal_name="ErgoCraft Furniture LLP",
            display_name="ErgoCraft Furniture (Demo)",
            business_type="manufacturer",
            pan="AABCE9012M",
            description=DEMO_NOTE + "Contract furniture maker focused on ergonomic workplace seating.",
            years_experience=6,
            address_line1="Survey 44, Demo Craft Cluster",
            city="Mumbai",
            district="Mumbai Suburban",
            state="Maharashtra",
            pincode="400058",
            contact_name="Meera Nair",
            contact_email="vendor3@demo.onvora.app",
            contact_phone="9876543214",
            delivery_capabilities="Mumbai Metropolitan Region delivery in 10-25 days.",
            installation_capabilities="Delivery with basic assembly.",
            warranty_support="24 month warranty on mesh and mechanism.",
            pricing_note="Indicative demo prices.",
            category_ids=[cats["office-furniture"].id],
            primary_category_id=cats["office-furniture"].id,
            service_locations=[ServiceLocationIn(state="Maharashtra", city="Mumbai", country="IN")],
        ),
    )

    # ---------------------------------------------------------------- catalogue
    accounts.create_catalogue_item(
        db,
        v1_auth,
        CatalogueItemIn(
            kind="product",
            category_id=cats["office-furniture"].id,
            name="Aeron-style Ergonomic Task Chair (Demo)",
            description=DEMO_NOTE + "Mesh back task chair with adjustable lumbar support and 3D armrests.",
            unit="units",
            indicative_price=Decimal("12500.00"),
            specifications={
                "back": "breathable mesh",
                "armrest": "3D adjustable",
                "gas_lift": "class 4",
                "warranty_months": 36,
            },
        ),
    )
    accounts.create_catalogue_item(
        db,
        v1_auth,
        CatalogueItemIn(
            kind="product",
            category_id=cats["office-furniture"].id,
            name="Height-Adjustable Standing Desk (Demo)",
            description=DEMO_NOTE + "Dual motor standing desk, 1200x750mm laminate top.",
            unit="units",
            indicative_price=Decimal("26500.00"),
            specifications={"motor": "dual", "height_range_cm": "72-120", "top": "1200x750 laminate"},
        ),
    )
    accounts.create_catalogue_item(
        db,
        v2_auth,
        CatalogueItemIn(
            kind="product",
            category_id=cats["it-hardware"].id,
            name="14-inch Business Laptop i5/16GB/512GB (Demo)",
            description=DEMO_NOTE + "Enterprise business laptop with 3 year onsite warranty.",
            unit="units",
            indicative_price=Decimal("68500.00"),
            specifications={"processor": "Intel Core i5", "ram_gb": 16, "storage_gb": 512, "screen_inch": 14},
        ),
    )
    accounts.create_catalogue_item(
        db,
        v3_auth,
        CatalogueItemIn(
            kind="product",
            category_id=cats["office-furniture"].id,
            name="Flow Mesh Chair (Demo)",
            description=DEMO_NOTE + "Ergonomic mesh chair with synchro-tilt mechanism.",
            unit="units",
            indicative_price=Decimal("9800.00"),
            specifications={"back": "mesh", "armrest": "adjustable", "warranty_months": 24},
        ),
    )

    # ------------------------------------------------------------- verification
    v1_ver = accounts.submit_verification(
        db,
        v1_auth,
        document_type="gst_certificate",
        document_number="27AABCK1234F1Z5",
        notes=DEMO_NOTE + "GST registration certificate for demo review.",
        upload=validate_upload("demo-kreate-gst-certificate.pdf", DEMO_PDF),
    )
    admin.review_verification(
        db,
        admin_auth,
        v1_ver.id,
        admin.VerificationReviewIn(
            outcome="verified",
            reason="Demo document verified by seed admin.",
            expires_at=now + timedelta(days=365),
        ),
    )
    accounts.submit_verification(
        db,
        v2_auth,
        document_type="pan_card",
        document_number="AABCT5678L",
        notes=DEMO_NOTE + "PAN card awaiting admin review in the demo.",
        upload=validate_upload("demo-technest-pan.pdf", DEMO_PDF),
    )
    v3_ver = accounts.submit_verification(
        db,
        v3_auth,
        document_type="incorporation_certificate",
        document_number="AABCE9012M",
        notes=DEMO_NOTE + "LLP incorporation certificate for demo review.",
        upload=validate_upload("demo-ergocraft-incorporation.pdf", DEMO_PDF),
    )
    admin.review_verification(
        db,
        admin_auth,
        v3_ver.id,
        admin.VerificationReviewIn(
            outcome="verified",
            reason="Demo document verified by seed admin.",
            expires_at=now + timedelta(days=365),
        ),
    )

    # Saved vendors for buyer 1
    db.add(SavedVendor(organisation_id=org1.id, vendor_id=v1.id, saved_by=buyer_user.id))
    db.add(SavedVendor(organisation_id=org1.id, vendor_id=v3.id, saved_by=buyer_user.id))
    db.commit()

    # ------------------------------------------------------------------ requests
    chairs_req = requests.create_request(
        db,
        buyer_auth,
        RequestCreate(
            title="Ergonomic office chairs for new HQ floor (Demo)",
            request_type="rfq",
            procurement_kind="product",
            category_id=cats["office-furniture"].id,
            description=(
                DEMO_NOTE + "We are furnishing a new 60-seat floor in Mumbai. Supply 45 ergonomic task chairs "
                "with adjustable lumbar support, mesh backs and a minimum 24 month warranty. Delivery and "
                "basic assembly at our Nariman Point office."
            ),
            quantity=Decimal("45"),
            unit="units",
            specs=[
                SpecIn(name="Back material", value="breathable mesh", is_required=True),
                SpecIn(name="Lumbar support", value="adjustable", is_required=True),
                SpecIn(name="Warranty", value="at least 24 months", is_required=True),
                SpecIn(name="Armrest", value="adjustable", is_required=False),
            ],
            budget_min=Decimal("400000"),
            budget_max=Decimal("520000"),
            budget_visibility="range",
            delivery_location_city="Mumbai",
            delivery_location_state="Maharashtra",
            delivery_location_pincode="400001",
            required_by_date=today + timedelta(days=28),
            delivery_days=21,
            warranty_required="24 months minimum",
            installation_required=True,
            installation_notes="Assembly in two phases across the 4th floor.",
            payment_terms="50% advance, 50% on delivery (buyer preference).",
            quotation_deadline=now + timedelta(days=7),
            visibility="public",
            bidding_mode="open",
            urgency="standard",
        ),
    )
    requests.publish_request(db, buyer_auth, chairs_req.id, confirmed=True)
    requests.invite_vendors(
        db,
        buyer_auth,
        chairs_req.id,
        RequestInviteIn(vendor_ids=[v1.id, v3.id, v2.id], message="Inviting you to quote for our demo requirement."),
    )
    matching.compute_and_store_matches(db, chairs_req)

    q1 = quotations.create_quotation(
        db,
        v1_auth,
        chairs_req.id,
        _quote_payload(
            [("Kreate Ergo Pro mesh task chair (Demo)", "units", "45", "10900")],
            tax_rate="18",
            transport="9500",
            installation="6500",
            delivery_days=18,
            warranty_months=36,
            proposal="Includes 36 month warranty, delivery and two-phase assembly at Nariman Point.",
            compliance=[
                {"specification": "Back material", "status": "complies"},
                {"specification": "Lumbar support", "status": "complies"},
                {"specification": "Warranty", "status": "complies"},
                {"specification": "Armrest", "status": "complies"},
            ],
        ),
        commit=True,
    )
    q3 = quotations.create_quotation(
        db,
        v3_auth,
        chairs_req.id,
        _quote_payload(
            [("ErgoCraft Flow mesh chair (Demo)", "units", "45", "9750")],
            tax_rate="18",
            transport="7000",
            installation="4500",
            delivery_days=22,
            warranty_months=24,
            proposal="Value offer with 24 month warranty and basic assembly.",
            compliance=[
                {"specification": "Back material", "status": "complies"},
                {"specification": "Lumbar support", "status": "complies"},
                {"specification": "Warranty", "status": "complies"},
                {"specification": "Armrest", "status": "complies"},
            ],
        ),
        commit=True,
    )

    laptops_req = requests.create_request(
        db,
        buyer_auth,
        RequestCreate(
            title="Business laptops for field sales team (Demo)",
            request_type="rfq",
            procurement_kind="product",
            category_id=cats["it-hardware"].id,
            description=(
                DEMO_NOTE + "Supply 20 business laptops (14 inch, Intel Core i5 or equivalent, 16GB RAM, "
                "512GB SSD) with 3 year onsite warranty and asset tagging."
            ),
            quantity=Decimal("20"),
            unit="units",
            specs=[
                SpecIn(name="Processor", value="Intel Core i5 or equivalent", is_required=True),
                SpecIn(name="RAM", value="16 GB", is_required=True),
                SpecIn(name="Storage", value="512 GB SSD", is_required=True),
                SpecIn(name="Warranty", value="3 year onsite", is_required=True),
            ],
            budget_min=Decimal("1250000"),
            budget_max=Decimal("1450000"),
            budget_visibility="range",
            delivery_location_city="Mumbai",
            delivery_location_state="Maharashtra",
            delivery_location_pincode="400001",
            required_by_date=today + timedelta(days=35),
            delivery_days=21,
            warranty_required="3 year onsite",
            installation_required=False,
            quotation_deadline=now + timedelta(days=10),
            visibility="public",
            bidding_mode="open",
            urgency="standard",
        ),
    )
    requests.publish_request(db, buyer_auth, laptops_req.id, confirmed=True)
    matching.compute_and_store_matches(db, laptops_req)
    quotations.create_quotation(
        db,
        v2_auth,
        laptops_req.id,
        _quote_payload(
            [("TechNest Business 14 laptop i5/16GB/512GB (Demo)", "units", "20", "66500")],
            tax_rate="18",
            transport="0",
            installation="1200",
            delivery_days=16,
            warranty_months=36,
            proposal="Includes asset tagging, imaging and 3 year onsite warranty.",
            compliance=[
                {"specification": "Processor", "status": "complies"},
                {"specification": "RAM", "status": "complies"},
                {"specification": "Storage", "status": "complies"},
                {"specification": "Warranty", "status": "complies"},
            ],
        ),
        commit=True,
    )

    # -------------------------------------------------- awarded and completed deal
    desks_req = requests.create_request(
        db,
        buyer_auth,
        RequestCreate(
            title="Height-adjustable standing desks for Mumbai HQ (Demo)",
            request_type="rfq",
            procurement_kind="product",
            category_id=cats["office-furniture"].id,
            description=DEMO_NOTE + "Supply 12 dual-motor height adjustable desks with laminate tops.",
            quantity=Decimal("12"),
            unit="units",
            specs=[
                SpecIn(name="Motor", value="dual motor", is_required=True),
                SpecIn(name="Height range", value="at least 70-120 cm", is_required=True),
                SpecIn(name="Top size", value="1200 x 750 mm", is_required=True),
            ],
            budget_min=Decimal("280000"),
            budget_max=Decimal("340000"),
            budget_visibility="range",
            delivery_location_city="Mumbai",
            delivery_location_state="Maharashtra",
            delivery_location_pincode="400001",
            required_by_date=today + timedelta(days=21),
            delivery_days=15,
            warranty_required="24 months",
            installation_required=True,
            quotation_deadline=now + timedelta(days=5),
            visibility="private",
            bidding_mode="open",
            urgency="standard",
        ),
    )
    requests.publish_request(db, buyer_auth, desks_req.id, confirmed=True)
    requests.invite_vendors(db, buyer_auth, desks_req.id, RequestInviteIn(vendor_ids=[v1.id]))
    desks_quote = quotations.create_quotation(
        db,
        v1_auth,
        desks_req.id,
        _quote_payload(
            [("Kreate Dual Motor Standing Desk 1200x750 (Demo)", "units", "12", "24500")],
            tax_rate="18",
            transport="6000",
            installation="4000",
            delivery_days=14,
            warranty_months=36,
            proposal="Dual motor frames with 3 year warranty and on-site installation.",
            compliance=[
                {"specification": "Motor", "status": "complies"},
                {"specification": "Height range", "status": "complies"},
                {"specification": "Top size", "status": "complies"},
            ],
        ),
        commit=True,
    )
    _req, po, contract = awards.award_request(
        db, buyer_auth, desks_req.id, AwardIn(quotation_id=desks_quote.id, notes="Demo award to Kreate Office Systems.")
    )
    awards.sign_contract(db, buyer_auth, contract.id)
    awards.sign_contract(db, v1_auth, contract.id)
    awards.acknowledge_order(db, v1_auth, po.id)
    po_row = db.get(type(po), po.id)
    milestone_id = po_row.milestones[0].id if hasattr(po_row, "milestones") and po_row.milestones else None
    if milestone_id is None:
        from app.models.award import DeliveryMilestone

        milestone = db.execute(
            select(DeliveryMilestone).where(DeliveryMilestone.purchase_order_id == po.id)
        ).scalars().first()
        milestone_id = milestone.id if milestone else None
    if milestone_id:
        awards.update_milestone(
            db, v1_auth, milestone_id, awards.MilestoneUpdateIn(status="completed", notes="Demo delivery completed.")
        )
        awards.confirm_milestone(db, buyer_auth, milestone_id)
    invoice = awards.create_invoice(
        db, v1_auth, po.id, InvoiceCreateIn(notes=DEMO_NOTE + "Demo tax invoice for the delivered desks.")
    )
    payment = awards.record_payment(
        db,
        buyer_auth,
        invoice.id,
        PaymentRecordIn(
            amount=invoice.total_amount,
            method="bank_transfer",
            reference="DEMO-UTR-2026-0001",
            notes=DEMO_NOTE + "Demo payment recorded by buyer.",
        ),
    )
    awards.confirm_payment(db, v1_auth, payment.id)
    awards.create_review(
        db,
        buyer_auth,
        po.id,
        ReviewCreateIn(
            rating=5,
            title="Demo review: smooth delivery and installation",
            comment=DEMO_NOTE + "Desks were delivered and installed as scheduled in this seeded demo order.",
        ),
    )

    # ------------------------------------------------- another awarded order in flight
    av_req = requests.create_request(
        db,
        buyer_auth,
        RequestCreate(
            title="Meeting room display and conferencing kit (Demo)",
            request_type="rfq",
            procurement_kind="product",
            category_id=cats["it-hardware"].id,
            description=DEMO_NOTE + "Supply and install a 75-inch display, camera bar and speakerphone for two rooms.",
            quantity=Decimal("2"),
            unit="sets",
            specs=[
                SpecIn(name="Display size", value="75 inch", is_required=True),
                SpecIn(name="Camera", value="4K PTZ or equivalent", is_required=True),
            ],
            budget_min=Decimal("380000"),
            budget_max=Decimal("460000"),
            budget_visibility="hidden",
            delivery_location_city="Mumbai",
            delivery_location_state="Maharashtra",
            delivery_location_pincode="400001",
            required_by_date=today + timedelta(days=40),
            delivery_days=20,
            warranty_required="2 years",
            installation_required=True,
            quotation_deadline=now + timedelta(days=6),
            visibility="public",
            bidding_mode="open",
            urgency="standard",
        ),
    )
    requests.publish_request(db, buyer_auth, av_req.id, confirmed=True)
    matching.compute_and_store_matches(db, av_req)
    av_quote = quotations.create_quotation(
        db,
        v2_auth,
        av_req.id,
        _quote_payload(
            [
                ("75-inch 4K commercial display (Demo)", "units", "2", "185000"),
                ("4K conferencing camera bar and speakerphone kit (Demo)", "sets", "2", "42000"),
            ],
            tax_rate="18",
            transport="8000",
            installation="10000",
            delivery_days=18,
            warranty_months=24,
            proposal="Supply, wall mounting and commissioning for two meeting rooms.",
        ),
        commit=True,
    )
    awards.award_request(db, buyer_auth, av_req.id, AwardIn(quotation_id=av_quote.id, notes="Demo award (pending signatures)."))

    # -------------------------------------------------- draft and closed examples
    requests.create_request(
        db,
        buyer_auth,
        RequestCreate(
            title="Annual office stationery refill (Demo draft)",
            request_type="rfq",
            procurement_kind="product",
            category_id=cats["stationery-supplies"].id,
            description=DEMO_NOTE + "Draft requirement for recurring monthly stationery supply.",
            quantity=Decimal("12"),
            unit="months",
            budget_max=Decimal("180000"),
            budget_visibility="hidden",
            delivery_location_city="Mumbai",
            delivery_location_state="Maharashtra",
            delivery_location_pincode="400001",
            quotation_deadline=now + timedelta(days=14),
            visibility="private",
            bidding_mode="open",
            urgency="standard",
            recurring=True,
        ),
    )

    # Second tenant gets its own visible requirement to demonstrate isolation.
    orbit_req = requests.create_request(
        db,
        buyer2_auth,
        RequestCreate(
            title="Warehouse packing supplies (Demo - Orbit Logistics)",
            request_type="rfq",
            procurement_kind="product",
            category_id=cats["packaging-materials"].id,
            description=DEMO_NOTE + "Corrugated boxes, stretch wrap and packing tape for Bengaluru warehouse.",
            quantity=Decimal("1"),
            unit="lot",
            budget_max=Decimal("90000"),
            budget_visibility="hidden",
            delivery_location_city="Bengaluru",
            delivery_location_state="Karnataka",
            delivery_location_pincode="560001",
            quotation_deadline=now + timedelta(days=9),
            visibility="private",
            bidding_mode="open",
            urgency="standard",
        ),
    )
    requests.publish_request(db, buyer2_auth, orbit_req.id, confirmed=True)

    summary = {
        "seeded": True,
        "password": password,
        "accounts": {
            "admin": "admin@demo.onvora.app",
            "buyer": "buyer@demo.onvora.app",
            "buyer_second_tenant": "buyer2@demo.onvora.app",
            "vendor": "vendor@demo.onvora.app",
            "vendor_pending_verification": "vendor2@demo.onvora.app",
            "vendor_secondary": "vendor3@demo.onvora.app",
        },
        "organisations": [org1.name, org2.name],
        "vendors": [v1.display_name, v2.display_name, v3.display_name],
        "requests": {
            "chairs_open": str(chairs_req.id),
            "laptops_open": str(laptops_req.id),
            "desks_completed": str(desks_req.id),
            "meeting_room_in_flight": str(av_req.id),
            "orbit_private": str(orbit_req.id),
        },
        "quotations": {"kreate_chairs": str(q1.id), "ergocraft_chairs": str(q3.id)},
        "orders": {"completed_po": po.po_number, "completed_contract": contract.contract_number},
    }
    if log:
        print("ONVORA demo seed complete.")
        print(f"  Admin:  {summary['accounts']['admin']} / {password}")
        print(f"  Buyer:  {summary['accounts']['buyer']} / {password}")
        print(f"  Vendor: {summary['accounts']['vendor']} / {password}")
        print("  All seeded records are labelled demo data.")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed ONVORA demo data (idempotent).")
    parser.add_argument("--password", default=None, help="Override demo account password")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()
    with SessionLocal() as db:
        summary = seed_demo(db, password=args.password, log=not args.quiet)
    if not summary.get("seeded"):
        print(f"No changes made: {summary.get('reason')}")


if __name__ == "__main__":
    main()
