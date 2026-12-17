// ===============================================================
// src/screens/discover/VendorProfileScreen.tsx
//
// Slice 3 added, per Cyril's sequenced plan: Portfolio, Similar
// Businesses, and Branches. Video is the one piece NOT included
// here -- React Native has no built-in video player; it needs the
// expo-av (or expo-video) package, which isn't installed yet.
// Flagged honestly rather than silently skipped -- see the note
// after this build.
//
// Portfolio: Service/Hybrid vendors only, matching web exactly.
// Verified client recommendations (via a SECURITY DEFINER RPC, same
// as web -- never queries the underlying request table directly,
// since that also holds the client's email).
// ===============================================================

import { useEffect, useState, useRef, useCallback } from "react";
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, ScrollView, Image, Linking, Modal, TextInput, Alert, KeyboardAvoidingView } from "react-native";
import { KeyboardAvoidingView as KAV } from "react-native";
import type { ScrollViewInstance } from "react-native";
import KeyboardAwareScroll from "../../components/KeyboardAwareScroll";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { FontAwesome6 } from "@expo/vector-icons";
import { useVideoPlayer, VideoView } from "expo-video";
import { useRoute, useNavigation, useFocusEffect } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../../navigation/RootNavigator";
import { supabase } from "../../lib/supabase";
import { usePullRefresh } from "../../lib/usePullRefresh";
import { uploadVendorFile } from "../../lib/uploadVendorFile";
import SpotlightMark from "../../components/SpotlightMark";
import AccountMenu from "../../components/AccountMenu";
import VerifiedBadge from "../../components/VerifiedBadge";
import FounderBadge from "../../components/FounderBadge";
import { colors } from "../../theme/colors";
import ReportModal, { ReportLink } from "../../components/ReportModal";

import { insertAnalytics } from "../../lib/analytics";
import ThumbImage from "../../components/ThumbImage";
type Route = RouteProp<RootStackParamList, "VendorProfile">;

const BRANCH_LIMITS: Record<string, number> = {
  free: 0, standard: 0, enterprise: 10, elite: 30, custom: Infinity,
};

// Matches web's VIDEO_LIMITS -- only whether video is allowed at all
// matters for customer-facing playback (duration/size limits only
// matter for the owner's UPLOAD flow, which is Vendor Core, not here).
const VIDEO_ALLOWED: Record<string, boolean> = {
  free: false, standard: true, enterprise: true, elite: true, custom: true,
};

// Owner editing limits -- identical to web's vendor/[slug]/page.tsx.
const SOCIAL_LIMITS: Record<string, number> = { free: 0, standard: 2, enterprise: 3, elite: 5, custom: Infinity };
const VIDEO_LIMITS: Record<string, { allowed: boolean; maxDuration: number; maxSize: number }> = {
  free: { allowed: false, maxDuration: 0, maxSize: 0 },
  standard: { allowed: true, maxDuration: 30, maxSize: 8 * 1024 * 1024 },
  enterprise: { allowed: true, maxDuration: 60, maxSize: 12 * 1024 * 1024 },
  elite: { allowed: true, maxDuration: 90, maxSize: 18 * 1024 * 1024 },
  custom: { allowed: true, maxDuration: 120, maxSize: 24 * 1024 * 1024 },
};
const DESCRIPTION_WORD_LIMITS: Record<string, number> = { free: 50, standard: 100, enterprise: 150, elite: 200, custom: 250 };
const SOCIAL_PLATFORMS = [
  { key: "instagram", label: "Instagram" }, { key: "facebook", label: "Facebook" }, { key: "tiktok", label: "TikTok" },
  { key: "youtube", label: "YouTube" }, { key: "website", label: "Website" },
];
function plainToHtml(text: string): string {
  return text.trim().replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
}

// Isolated into its own component because useVideoPlayer is a hook --
// it can't be called conditionally inside VendorProfileScreen itself,
// so this only mounts once a real video URL exists.
function VendorVideoPlayer({ uri, posterUrl, onFirstPlay }: { uri: string; posterUrl?: string | null; onFirstPlay?: () => void }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
  });
  const videoRef = useRef<VideoView>(null);
  const [playing, setPlaying] = useState(false);
  // The cover picture shows before play and again after the video ends.
  const [showPoster, setShowPoster] = useState(true);
  const [showControls, setShowControls] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Counts one "video play" per visit (not every pause/resume).
  const played = useRef(false);
  const onFirstPlayRef = useRef(onFirstPlay);
  onFirstPlayRef.current = onFirstPlay;

  // Our own simple controls instead of the phone's built-in player
  // bar, which stays on screen ~5 seconds and cannot be shortened.
  // While playing, the buttons fade after 1.5s; paused/ended keeps them.
  const clearTimer = () => { if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; } };
  const flashControls = useCallback(() => {
    setShowControls(true);
    clearTimer();
    hideTimer.current = setTimeout(() => setShowControls(false), 1500);
  }, []);

  useEffect(() => {
    const sub = player.addListener("playingChange", ({ isPlaying }) => {
      setPlaying(isPlaying);
      if (isPlaying) setShowPoster(false);
      if (isPlaying && !played.current) { played.current = true; onFirstPlayRef.current?.(); }
      if (isPlaying) flashControls();
      else { clearTimer(); setShowControls(true); }
    });
    // When the video ends: wind back to the start and bring the cover picture back.
    const endSub = player.addListener("playToEnd", () => {
      setShowPoster(true);
      setShowControls(true);
      try { player.currentTime = 0; } catch { /* ignore */ }
    });
    return () => { sub.remove(); endSub.remove(); clearTimer(); };
  }, [player, flashControls]);

  const togglePlay = () => {
    if (playing) { player.pause(); return; }
    if (player.duration > 0 && player.currentTime >= player.duration - 0.2) player.currentTime = 0;
    player.play();
  };
  const onTapVideo = () => {
    if (!showControls) { if (playing) flashControls(); else setShowControls(true); }
    else togglePlay();
  };

  return (
    <View style={styles.videoPlayer}>
      <VideoView
        ref={videoRef}
        style={StyleSheet.absoluteFill}
        player={player}
        fullscreenOptions={{ enable: true }}
        allowsPictureInPicture
        nativeControls={false}
        contentFit="contain"
      />
      {showPoster && !!posterUrl && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Image source={{ uri: posterUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        </View>
      )}
      <TouchableOpacity activeOpacity={1} style={StyleSheet.absoluteFill} onPress={onTapVideo}>
        {showControls && (
          <View style={styles.videoOverlay} pointerEvents="box-none">
            <View style={styles.videoPlayBtn} pointerEvents="none">
              <FontAwesome6 name={playing ? "pause" : "play"} size={22} color="#fff" />
            </View>
          </View>
        )}
      </TouchableOpacity>
      {showControls && (
        <TouchableOpacity
          style={styles.videoFullBtn}
          onPress={() => { videoRef.current?.enterFullscreen(); }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <FontAwesome6 name="expand" size={16} color="#fff" />
        </TouchableOpacity>
      )}
    </View>
  );
}

type Vendor = {
  is_founder?: boolean;
  id: string; slug: string; name: string; category: string; subcategory: string;
  address: string; phone: string; telephone: string; whatsapp: string; email: string;
  logo_url: string | null; cover_url: string | null; description: string | null;
  open_time: string | null; close_time: string | null; business_days: string | null;
  verification_status: string; average_rating: number; reviews_count: number;
  auth_user_id: string; latitude: number | null; longitude: number | null; is_sponsored: boolean;
  business_type: string | null; plan_tier: string;
};

type SocialLink = { id: string; platform: string; url: string };
type Review = { id: string; reviewer_name: string; review_text: string; created_at: string; customer_id: string | null };
type Product = { id: string; slug: string; product_name: string; display_subcategory?: string | null; price: number; primary_image_url: string | null; available_location_ids?: number[] | null };
type Service = {
  id: string; slug: string; service_name: string; starting_price: number; short_description: string | null; representative_image_url?: string | null;
  available_location_ids?: number[] | null;
};
type PortfolioItem = {
  id: string; title: string; description: string | null; client_name: string | null;
  completed_on: string | null;
};
type PortfolioRecommendation = { recommender_name: string; recommender_company: string | null; message: string };
type SimilarBusiness = {
  id: string; slug: string; name: string; logo_url: string | null;
  verification_status: string; average_rating: number; reviews_count: number;
};
type Branch = { id: string; branch_name: string | null; address: string | null; latitude: number | null; longitude: number | null };

const SOCIAL_ICON_MAP: Record<string, string> = {
  instagram: "instagram", facebook: "facebook", tiktok: "tiktok", youtube: "youtube", website: "globe",
};

function Badge({ status }: { status: string }) {
  return <VerifiedBadge status={status} size={20} />;
}

function SmallBadge({ status }: { status: string }) {
  return <VerifiedBadge status={status} size={14} />;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
}

function formatTime(time: string | null | undefined): string {
  if (!time) return "";
  const [hour, minute] = time.split(":");
  const h = Number(hour);
  const suffix = h >= 12 ? "PM" : "AM";
  const displayHour = h % 12 || 12;
  return `${displayHour}:${minute} ${suffix}`;
}

function formatCompletedDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function getRelativeDate(dateStr: string): string {
  const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24));
  if (days <= 0) return "Today";
  if (days < 7) return `${days} day${days > 1 ? "s" : ""} ago`;
  const weeks = Math.min(3, Math.floor(days / 7));
  return `${weeks} week${weeks > 1 ? "s" : ""} ago`;
}

function initialsOf(text: string): string {
  return text.split(" ").map((p) => p.charAt(0)).join("").substring(0, 2).toUpperCase();
}

export default function VendorProfileScreen() {
  const route = useRoute<Route>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { slug } = route.params;
  // Opened from a branch card in search: show only what is available at that branch.
  const branchViewId = route.params?.branchId ?? null;

  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [socialLinks, setSocialLinks] = useState<SocialLink[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  // Request a Visit only shows when the vendor has a service in a home-service category (categories.allows_visit_request)
  const [visitAllowed, setVisitAllowed] = useState(false);
  const [portfolioItems, setPortfolioItems] = useState<PortfolioItem[]>([]);
  const [portfolioRecs, setPortfolioRecs] = useState<Record<string, PortfolioRecommendation>>({});
  const [showAllPortfolio, setShowAllPortfolio] = useState(false);
  const [similarBusinesses, setSimilarBusinesses] = useState<SimilarBusiness[]>([]);
  const [similarLoaded, setSimilarLoaded] = useState(false);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOwner, setIsOwner] = useState(false);
  const [trialActive, setTrialActive] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const firstFocus = useRef(true);
  // Which vendor we already counted a profile view for, so pulling to
  // refresh or coming back to the screen does not count extra views.
  const viewLoggedFor = useRef<string | null>(null);
  // Re-read the profile whenever the person comes back to this screen
  // (e.g. after upgrading their plan on the website), so plan limits,
  // video and other details are never stale.
  useFocusEffect(useCallback(() => {
    if (firstFocus.current) { firstFocus.current = false; return; }
    setReloadKey((k) => k + 1);
  }, []));
  const [videoRecordId, setVideoRecordId] = useState<string | null>(null);
  const [videoThumbUrl, setVideoThumbUrl] = useState<string | null>(null);
  const [thumbBusy, setThumbBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoStatus, setVideoStatus] = useState("");
  const [socialOpen, setSocialOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ type: "review" | "vendor"; id: string; what: string } | null>(null);
  const [newPlatform, setNewPlatform] = useState("instagram");
  const [newSocialUrl, setNewSocialUrl] = useState("");
  const [socialBusy, setSocialBusy] = useState(false);
  const [editingAbout, setEditingAbout] = useState(false);
  const [aboutDraft, setAboutDraft] = useState("");
  const [savingAbout, setSavingAbout] = useState(false);

  const [favoriteVisible, setFavoriteVisible] = useState(false);
  const [isFavorited, setIsFavorited] = useState(false);
  const [favoriteCustomerId, setFavoriteCustomerId] = useState<string | null>(null);
  const [favoriteBusy, setFavoriteBusy] = useState(false);

  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const [visitCustomer, setVisitCustomer] = useState<{ id: string; name: string; phone: string | null } | null>(null);
  const [visitPhone, setVisitPhone] = useState("");
  const [visitLocation, setVisitLocation] = useState("");
  const [visitMessage, setVisitMessage] = useState("");
  const [submittingVisit, setSubmittingVisit] = useState(false);
  const [visitSubmitted, setVisitSubmitted] = useState(false);

  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [reviewingCustomer, setReviewingCustomer] = useState<{ id: string; name: string; email: string } | null>(null);
  const [reviewerName, setReviewerName] = useState("");
  const [reviewerEmail, setReviewerEmail] = useState("");
  const [reviewText, setReviewText] = useState("");
  const [reviewRating, setReviewRating] = useState(0);
  const [submittingReview, setSubmittingReview] = useState(false);

  async function load() {
    const { data: { session: __s } } = await supabase.auth.getSession(); const user = __s?.user ?? null;

    const { data: v } = await supabase.from("vendors").select("*").eq("slug", slug).maybeSingle();
    if (!v) { setLoading(false); return; }
    const owner = !!(user && v.auth_user_id === user.id);
    // A business with no product or service is not public. Only its owner can open it.
    if (!owner) {
      const { data: listed } = await supabase.rpc("vendor_is_listed", { p_vendor_id: v.id });
      if (listed === false) { setLoading(false); return; }
    }
    setVendor(v);
    setIsOwner(owner);
    // Same as the website: record one profile view per visit, visitors only.
    if (!owner && viewLoggedFor.current !== v.id) {
      viewLoggedFor.current = v.id;
      insertAnalytics({ vendor_id: v.id, event_type: "profile_view" }).then(() => {});
    }
    if (v.plan_tier === "free" && v.trial_started_at) {
      const days = Math.floor((Date.now() - new Date(v.trial_started_at).getTime()) / (1000 * 60 * 60 * 24));
      setTrialActive(days <= 90);
    }

    // Speed: these sections do not depend on each other, so they are
    // fetched together (one wait) instead of one after another.
    await Promise.all([
      (async () => {
      const { data: links } = await supabase.rpc("get_vendor_social_links", { p_vendor_id: v.id });
      setSocialLinks(links || []);
      })(),
      (async () => {
      const { data: revs } = await supabase
        .from("vendor_reviews")
        .select("id, reviewer_name, review_text, created_at, customer_id")
        .eq("vendor_id", v.id)
        .order("created_at", { ascending: false })
        .limit(10);
      setReviews(revs || []);
      })(),
      (async () => {
      const { data: prods } = await supabase
        .from("vendor_products")
        .select("id, slug, product_name, display_subcategory, price, primary_image_url")
        .eq("vendor_id", v.id)
        .eq("moderation_status", "approved")
        .order("display_order", { ascending: true });
      setProducts(prods || []);

      const { data: servs } = await supabase
        .from("vendor_services")
        .select("id, slug, service_name, starting_price, short_description, representative_image_url, category_id")
        .eq("vendor_id", v.id)
        .eq("moderation_status", "approved");
      setServices(servs || []);

      const catIds = new Set<string>(((servs as { category_id?: string | null }[]) || []).map((s) => s.category_id).filter(Boolean) as string[]);
      const { data: vrow } = await supabase.from("vendors").select("category_id").eq("id", v.id).maybeSingle();
      if (vrow?.category_id) catIds.add(vrow.category_id);
      if (catIds.size === 0) { setVisitAllowed(false); } else {
        const { data: okCats } = await supabase.from("categories").select("id").eq("allows_visit_request", true).in("id", Array.from(catIds));
        setVisitAllowed((okCats || []).length > 0);
      }
      })(),
      (async () => {
      // Portfolio — Service/Hybrid vendors only, matching web
      if (v.business_type === "service" || v.business_type === "hybrid") {
        const { data: items } = await supabase
          .from("vendor_portfolio_items")
          .select("id, title, description, client_name, completed_on")
          .eq("vendor_id", v.id)
          .order("display_order", { ascending: true });
        const portfolioList = items || [];
        setPortfolioItems(portfolioList);

        const entries = await Promise.all(
          portfolioList.map(async (item) => {
            const { data: rec } = await supabase
              .rpc("get_portfolio_recommendation", { p_portfolio_item_id: item.id })
              .maybeSingle();
            return [item.id, rec] as const;
          })
        );
        const byItem: Record<string, PortfolioRecommendation> = {};
        for (const [id, rec] of entries) if (rec) byItem[id] = rec as PortfolioRecommendation;
        setPortfolioRecs(byItem);
      }
      })(),
      (async () => {
      // Similar Businesses
      const { data: similar } = await supabase.rpc("get_similar_businesses", {
        p_exclude_vendor_id: v.id,
        p_target_category: v.category,
        p_limit: 6,
      });
      setSimilarBusinesses(similar || []);
      setSimilarLoaded(true);
      })(),
      (async () => {
      // Branches — read-only list, respecting plan limit
      const { data: branchData } = await supabase
        .from("branches")
        .select("id, branch_name, address, latitude, longitude")
        .eq("vendor_id", v.id)
        .eq("account_status", "active");
      const limit = BRANCH_LIMITS[v.plan_tier] ?? 0;
      setBranches(branchData && limit > 0 ? branchData.slice(0, limit) : []);
      })(),
      (async () => {
      // Video — only if the plan allows it, matching web's VIDEO_LIMITS
      if (VIDEO_ALLOWED[v.plan_tier]) {
        const { data: media } = await supabase
          .from("vendor_media")
          .select("id, file_url, thumbnail_url")
          .eq("vendor_id", v.id)
          .eq("media_type", "video")
          .limit(1);
        setVideoUrl(media?.[0]?.file_url || null);
        setVideoRecordId(media?.[0]?.id || null);
        setVideoThumbUrl(media?.[0]?.thumbnail_url || null);
      }
      })(),
      (async () => {
      // Favorite state — logged-in customer, not the owner
      if (user && v.auth_user_id !== user.id) {
        const { data: customer } = await supabase.from("customers").select("id").eq("auth_user_id", user.id).maybeSingle();
        if (customer) {
          setFavoriteCustomerId(customer.id);
          const { data: fav } = await supabase.from("customer_favorites").select("id").eq("customer_id", customer.id).eq("vendor_id", v.id).maybeSingle();
          setIsFavorited(!!fav);
          setFavoriteVisible(true);
        }
      }
      })(),
    ]);

    setLoading(false);
  }

  useEffect(() => { load(); }, [slug, reloadKey]);
  const { refreshControl } = usePullRefresh(load);

  // Records visitor actions for the vendor's Business Insights, and (for
  // call / WhatsApp taps) fires a Lead Alert if the vendor has them on.
  // Same behaviour as the website's logEvent. Never blocks the action.
  async function logEvent(eventType: string) {
    if (!vendor) return;
    try { await insertAnalytics({ vendor_id: vendor.id, event_type: eventType }); }
    catch { /* non-fatal */ }
    if (eventType === "phone_click" || eventType === "whatsapp_click") {
      try {
        supabase.functions.invoke("notify-lead", {
          body: { vendor_id: vendor.id, action: eventType === "whatsapp_click" ? "whatsapp" : "call" },
        });
      } catch { /* non-fatal */ }
    }
  }

  // "Catalog" button: scrolls down to Products & Services (as on the website).
  const scrollRef = useRef<ScrollViewInstance>(null);
  const contentY = useRef(0);
  const catalogY = useRef<number | null>(null);
  const goToCatalog = () => {
    logEvent("catalog_visit");
    if (catalogY.current === null) { Alert.alert("Nothing to show yet", "This business hasn't added any products or services yet."); return; }
    scrollRef.current?.scrollTo({ y: Math.max(0, contentY.current + catalogY.current - 12), animated: true });
  };

  async function toggleFavorite() {
    if (!vendor || !favoriteCustomerId || favoriteBusy) return;
    setFavoriteBusy(true);
    if (isFavorited) {
      await supabase.from("customer_favorites").delete().eq("customer_id", favoriteCustomerId).eq("vendor_id", vendor.id);
      setIsFavorited(false);
    } else {
      await supabase.from("customer_favorites").insert({ customer_id: favoriteCustomerId, vendor_id: vendor.id });
      setIsFavorited(true);
    }
    setFavoriteBusy(false);
  }

  async function openVisitModal() {
    const { data: { session: __s } } = await supabase.auth.getSession(); const user = __s?.user ?? null;
    if (!user) { navigation.navigate("CustomerLogin", { reason: "continue" }); return; }
    const { data: customer } = await supabase.from("customers").select("id, name, phone").eq("auth_user_id", user.id).maybeSingle();
    if (!customer) { navigation.navigate("CustomerLogin", { reason: "continue" }); return; }
    setVisitCustomer(customer);
    setVisitPhone(customer.phone || "");
    setVisitLocation("");
    setVisitMessage("");
    setVisitSubmitted(false);
    setVisitModalOpen(true);
  }

  async function submitVisit() {
    if (!vendor || !visitCustomer) return;
    if (!visitPhone.trim()) { alert("Please add a phone number so the vendor can confirm it's really you."); return; }
    if (!visitLocation.trim()) { alert("Please add the location or address for the visit."); return; }
    setSubmittingVisit(true);
    if (visitPhone.trim() !== (visitCustomer.phone || "")) {
      await supabase.from("customers").update({ phone: visitPhone.trim() }).eq("id", visitCustomer.id);
    }
    const { error } = await supabase.from("visit_requests").insert({
      vendor_id: vendor.id,
      customer_id: visitCustomer.id,
      customer_name: visitCustomer.name || "",
      customer_phone: visitPhone.trim(),
      location_note: visitLocation.trim(),
      message: visitMessage.trim() || null,
    });
    setSubmittingVisit(false);
    if (error) { alert("Unable to send the visit request. Please try again."); return; }
    setVisitSubmitted(true);
  }

  // "Leave Review" on a Results card lands here with openReview set --
  // open the review form once the vendor has loaded (not for owners).
  const [autoReviewDone, setAutoReviewDone] = useState(false);
  useEffect(() => {
    if (route.params?.openReview && vendor && !isOwner && !autoReviewDone) {
      setAutoReviewDone(true);
      openReviewModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendor, isOwner]);

  async function openReviewModal() {
    const { data: { session: __s } } = await supabase.auth.getSession(); const user = __s?.user ?? null;
    if (user) {
      const { data: customer } = await supabase.from("customers").select("id, name, email").eq("auth_user_id", user.id).maybeSingle();
      if (customer) {
        setReviewingCustomer(customer);
        setReviewerName(customer.name || "");
        setReviewerEmail(customer.email || "");
      }
    }
    setReviewModalOpen(true);
  }

  async function submitReview() {
    if (!vendor || !reviewRating || !reviewerName.trim() || !reviewerEmail.trim() || !reviewText.trim()) {
      alert("Please fill in your name, email, rating, and review.");
      return;
    }
    setSubmittingReview(true);
    const { error } = await supabase.from("vendor_reviews").insert({
      vendor_id: vendor.id,
      reviewer_name: reviewerName.trim(),
      reviewer_email: reviewerEmail.trim(),
      review_text: reviewText.trim(),
      rating: reviewRating,
      customer_id: reviewingCustomer?.id || null,
    });
    setSubmittingReview(false);
    if (error) {
      alert(error.code === "42501" ? "You cannot submit a review for yourself." : "Unable to submit review.");
      return;
    }
    setReviewModalOpen(false);
    setReviewText(""); setReviewRating(0);
    const { data: revs } = await supabase.from("vendor_reviews").select("id, reviewer_name, review_text, created_at, customer_id").eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(10);
    setReviews(revs || []);
    const { data: updated } = await supabase.from("vendors").select("average_rating, reviews_count").eq("id", vendor.id).maybeSingle();
    if (updated) setVendor((v) => v ? { ...v, ...updated } : v);
  }

  // "Available at": items can be limited to some locations (0 = head office, other numbers = branch ids).
  // On the main page every item shows where it is available; opened from a branch card, only that branch's items.
  const availableAtLabel = (ids?: number[] | null): string | null => {
    if (!ids || ids.length === 0) return null;
    return ids
      .map((id) => (id === 0 ? "Head office" : branches.find((b) => Number(b.id) === id)?.branch_name || "Branch"))
      .join(", ");
  };
  const atThisLocation = (ids?: number[] | null) =>
    branchViewId == null || !ids || ids.length === 0 || ids.includes(branchViewId);
  const visibleProducts = products.filter((p) => atThisLocation(p.available_location_ids));
  const visibleServices = services.filter((s) => atThisLocation(s.available_location_ids));

  if (loading) {
    return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  }
  if (!vendor) {
    return <View style={styles.center}><Text style={styles.emptyText}>Vendor not found.</Text></View>;
  }

  const mapHref = vendor.latitude && vendor.longitude
    ? `https://www.google.com/maps/search/?api=1&query=${vendor.latitude},${vendor.longitude}`
    : vendor.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(vendor.address)}` : null;

  const plainDescription = vendor.description ? stripHtml(vendor.description) : "";

  // ── OWNER EDITING (own profile only) ────────────────────────────
  // Same rules as web's vendor/[slug]/page.tsx: cover/logo go through
  // the validate-upload function; video goes straight to the
  // "vendor-videos" bucket with plan-based duration/size limits; social
  // link and description limits depend on the plan.
  const ownerVideoLimits = VIDEO_LIMITS[vendor.plan_tier] || VIDEO_LIMITS.free;
  const effectiveSocialLimit = vendor.plan_tier === "free" ? 0 : (SOCIAL_LIMITS[vendor.plan_tier] ?? 0);

  const removeFromBucket = async (url: string, bucket: string) => {
    const path = url.split(`/${bucket}/`)[1];
    if (path) {
      // Also removes the photo's small card copy (2026-11-10).
      const { error } = await supabase.storage.from(bucket).remove([path, `thumbs/${path}`]);
      if (error) console.error(`${bucket} delete error:`, error);
    }
  };

  const pickPhoto = async (square: boolean, cover = false) => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permission needed", "Please allow photo access in your phone's Settings.");
      return null;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.8, base64: true,
      // Cover pictures open the phone's crop screen in the cover shape (920 x 300).
      allowsEditing: square || cover, aspect: square ? [1, 1] : cover ? [920, 300] : undefined,
    });
    if (result.canceled || !result.assets[0]?.base64) return null;
    return result.assets[0];
  };

  const changeCover = async () => {
    if (!vendor || coverBusy) return;
    const asset = await pickPhoto(false, true);
    if (!asset) return;
    setCoverBusy(true);
    try {
      const up = await uploadVendorFile(asset.base64 as string, asset.fileName || `cover-${Date.now()}.jpg`, "cover");
      if (!up.publicUrl) throw new Error("Upload failed. Please try again.");
      if (vendor.cover_url) await removeFromBucket(vendor.cover_url, "vendor-branding");
      const { error } = await supabase.from("vendors").update({ cover_url: up.publicUrl }).eq("id", vendor.id);
      if (error) throw new Error(`Uploaded, but could not save cover image: ${error.message}`);
      setVendor({ ...vendor, cover_url: up.publicUrl });
    } catch (e: any) {
      Alert.alert("Cover upload failed", e?.message || "Please try again.");
    } finally {
      setCoverBusy(false);
    }
  };

  const removeCover = () => {
    if (!vendor) return;
    Alert.alert("Delete cover image?", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        if (vendor.cover_url) await removeFromBucket(vendor.cover_url, "vendor-branding");
        const { error } = await supabase.from("vendors").update({ cover_url: null }).eq("id", vendor.id);
        if (error) { Alert.alert("Error", `Could not remove cover image: ${error.message}`); return; }
        setVendor({ ...vendor, cover_url: null });
      } },
    ]);
  };

  const changeLogo = async () => {
    if (!vendor || logoBusy) return;
    const asset = await pickPhoto(true);
    if (!asset) return;
    setLogoBusy(true);
    try {
      const up = await uploadVendorFile(asset.base64 as string, asset.fileName || `logo-${Date.now()}.jpg`, "logo");
      if (!up.publicUrl) throw new Error("Upload failed. Please try again.");
      if (vendor.logo_url) await removeFromBucket(vendor.logo_url, "vendor-branding");
      const { error } = await supabase.from("vendors").update({ logo_url: up.publicUrl }).eq("id", vendor.id);
      if (error) throw new Error(`Uploaded, but could not save logo: ${error.message}`);
      setVendor({ ...vendor, logo_url: up.publicUrl });
    } catch (e: any) {
      Alert.alert("Logo upload failed", e?.message || "Please try again.");
    } finally {
      setLogoBusy(false);
    }
  };

  const logoMenu = () => {
    if (!vendor) return;
    const buttons: any[] = [{ text: vendor.logo_url ? "Change logo" : "Add logo", onPress: changeLogo }];
    if (vendor.logo_url) {
      buttons.push({ text: "Delete logo", style: "destructive", onPress: async () => {
        if (vendor.logo_url) await removeFromBucket(vendor.logo_url, "vendor-branding");
        const { error } = await supabase.from("vendors").update({ logo_url: null }).eq("id", vendor.id);
        if (error) { Alert.alert("Error", `Could not remove logo: ${error.message}`); return; }
        setVendor({ ...vendor, logo_url: null });
      } });
    }
    buttons.push({ text: "Cancel", style: "cancel" });
    Alert.alert("Business logo", undefined, buttons);
  };

  const reloadSocial = async () => {
    if (!vendor) return;
    const { data } = await supabase.rpc("get_vendor_social_links", { p_vendor_id: vendor.id });
    setSocialLinks(data || []);
  };

  const addSocial = async () => {
    if (!vendor || socialBusy) return;
    let url = newSocialUrl.trim();
    if (!url) { Alert.alert("Missing link", "Please enter a link."); return; }
    if (!url.startsWith("http://") && !url.startsWith("https://")) url = "https://" + url;
    try { new URL(url); } catch { Alert.alert("Invalid link", "Invalid link format."); return; }
    if (socialLinks.length >= effectiveSocialLimit) {
      Alert.alert("Limit reached", "You have reached the maximum number of social links allowed for your plan.");
      return;
    }
    setSocialBusy(true);
    const { error } = await supabase.from("vendor_social_links").insert({ vendor_id: vendor.id, platform: newPlatform, url });
    setSocialBusy(false);
    if (error) { Alert.alert("Error", "Couldn't add the link. Please try again."); return; }
    setNewSocialUrl("");
    reloadSocial();
  };

  const deleteSocial = (id: string) => {
    Alert.alert("Remove this link?", undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        const { error } = await supabase.from("vendor_social_links").delete().eq("id", id);
        if (error) { Alert.alert("Error", "Couldn't remove the link."); return; }
        reloadSocial();
      } },
    ]);
  };

  const startEditAbout = () => { setAboutDraft(plainDescription); setEditingAbout(true); };

  const saveAbout = async () => {
    if (!vendor || savingAbout) return;
    if (aboutDraft.trim() === plainDescription.trim()) { setEditingAbout(false); return; }
    const limit = DESCRIPTION_WORD_LIMITS[vendor.plan_tier] ?? 100;
    const words = aboutDraft.trim() ? aboutDraft.trim().split(/\s+/).length : 0;
    if (words > limit) {
      Alert.alert("Description too long", `Your description exceeds the ${limit}-word limit for your plan. Changes were not saved.`);
      return;
    }
    setSavingAbout(true);
    const html = plainToHtml(aboutDraft);
    const { error } = await supabase.from("vendors").update({ description: html }).eq("id", vendor.id);
    setSavingAbout(false);
    if (error) { Alert.alert("Couldn't save", error.message); return; }
    setVendor({ ...vendor, description: html });
    setEditingAbout(false);
  };

  const uploadVideo = async () => {
    if (!vendor || videoBusy) return;
    const limits = ownerVideoLimits;
    if (!limits.allowed) { Alert.alert("Not available", "Video upload is not available on your plan."); return; }
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") { Alert.alert("Permission needed", "Please allow access in your phone's Settings."); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Videos, quality: 1 });
    if (result.canceled || !result.assets[0]) return;
    const a = result.assets[0];

    const isVideo = (a.mimeType || "").startsWith("video/") || a.type === "video";
    if (!isVideo) { Alert.alert("Not a video", "Please choose a video from your phone."); return; }
    const isMp4 = a.mimeType === "video/mp4" || /\.mp4$/i.test(a.uri) || /\.mp4$/i.test(a.fileName || "");
    const durSec = a.duration ? a.duration / 1000 : 0;
    // Length can't be shortened by resizing, so this limit stays.
    if (durSec > limits.maxDuration) {
      Alert.alert("Video too long", `This video is ${Math.round(durSec)} seconds. Your plan allows videos up to ${limits.maxDuration} seconds.`);
      return;
    }

    setVideoBusy(true);
    setVideoStatus("Preparing video...");
    let tempUri: string | null = null;
    try {
      let uploadUri = a.uri;
      // Already a small 720p MP4? Upload it untouched. Otherwise resize it
      // on the phone so it fits the plan's size limit.
      const alreadyFine = isMp4 && !!a.fileSize && a.fileSize <= limits.maxSize
        && !!a.width && !!a.height && Math.max(a.width, a.height) <= 1280 && Math.min(a.width, a.height) <= 720;
      if (!alreadyFine) {
        let Compressor: any = null;
        try { Compressor = require("react-native-compressor").Video; } catch { Compressor = null; }
        if (!Compressor) throw new Error("Video resizing isn't available in this version of the app. Please install the latest Spotlight app.");
        // Data rate that fits the plan's size limit (10% safety margin, ~96 kbps for sound).
        const seconds = durSec || limits.maxDuration;
        const budget = Math.floor(limits.maxSize * 8 * 0.9 / seconds - 96000);
        const bitrate = Math.min(2500000, Math.max(300000, budget));
        const run = (br: number) => Compressor.compress(
          a.uri,
          { compressionMethod: "manual", maxSize: 1280, bitrate: br },
          (p: number) => setVideoStatus(`Preparing video... ${Math.round(p <= 1 ? p * 100 : p)}%`),
        ) as Promise<string>;
        let out = await run(bitrate);
        tempUri = out;
        let outSize = new File(out).size;
        if (outSize > limits.maxSize) {
          // Slightly too big: try once more at a lower quality.
          try { new File(out).delete(); } catch { /* ignore */ }
          setVideoStatus("Preparing video...");
          out = await run(Math.max(250000, Math.floor(bitrate * 0.6)));
          tempUri = out;
          outSize = new File(out).size;
          if (outSize > limits.maxSize) {
            throw new Error(`Even after resizing, this video is ${(outSize / 1048576).toFixed(1)}MB. Your plan allows ${Math.round(limits.maxSize / 1048576)}MB. Please choose a shorter video.`);
          }
        }
        uploadUri = out;
      }

      setVideoStatus("Uploading video...");
      // Read the video straight from the phone's storage with Expo's own
      // file reader (the browser-style fetch() produced empty 14-byte
      // files, and form-data uploads aren't supported by Expo's fetch).
      const bytes = await new File(uploadUri).bytes();
      if (!bytes || bytes.length < 1000) throw new Error("Could not read the video from your phone. Please try again.");
      const path = `${vendor.id}/video/video-${Date.now()}.mp4`;
      const { error: upErr } = await supabase.storage.from("vendor-videos").upload(path, bytes, { contentType: "video/mp4" });
      if (upErr) throw new Error(`Could not upload video: ${upErr.message}`);
      const { data: urlData } = supabase.storage.from("vendor-videos").getPublicUrl(path);

      // Safety check: confirm the saved file is really the size of the
      // video that was sent, so a broken upload can never be kept.
      {
        let savedSize = 0;
        try {
          const head = await fetch(urlData.publicUrl, { method: "HEAD" });
          savedSize = Number(head.headers.get("content-length") || 0);
        } catch { /* fall through to the mismatch check */ }
        if (!savedSize || Math.abs(savedSize - bytes.length) > bytes.length * 0.02) {
          await supabase.storage.from("vendor-videos").remove([path]);
          throw new Error("The video didn't upload completely. Please check your connection and try again.");
        }
      }
      const { data: inserted, error: insErr } = await supabase.from("vendor_media").insert({
        vendor_id: vendor.id, media_type: "video", file_url: urlData.publicUrl, display_order: Math.floor(Date.now() / 1000),
      }).select("id").single();
      if (insErr) throw new Error(`Uploaded, but could not save video: ${insErr.message}`);
      // New video is saved -- now remove the old one.
      if (videoUrl && videoRecordId) {
        await removeFromBucket(videoUrl, "vendor-videos");
        if (videoThumbUrl) await removeFromBucket(videoThumbUrl, "vendor-branding");
        await supabase.from("vendor_media").delete().eq("id", videoRecordId);
      }
      setVideoUrl(urlData.publicUrl);
      setVideoRecordId(inserted?.id || null);
      setVideoThumbUrl(null);
    } catch (e: any) {
      Alert.alert("Video upload failed", e?.message || "Please try again on a stronger connection.");
    } finally {
      if (tempUri) { try { new File(tempUri).delete(); } catch { /* ignore */ } }
      setVideoStatus("");
      setVideoBusy(false);
    }
  };

  // Video thumbnail: the vendor's own cover picture. Without one, the first frame shows.
  const changeThumbnail = async () => {
    if (!vendor || !videoRecordId || thumbBusy) return;
    const asset = await pickPhoto(false);
    if (!asset) return;
    setThumbBusy(true);
    try {
      const up = await uploadVendorFile(asset.base64 as string, asset.fileName || `thumb-${Date.now()}.jpg`, "video_thumbnail");
      if (!up.publicUrl) throw new Error("Upload failed. Please try again.");
      const { error } = await supabase.from("vendor_media").update({ thumbnail_url: up.publicUrl }).eq("id", videoRecordId);
      if (error) {
        await removeFromBucket(up.publicUrl, "vendor-branding");
        throw new Error(`Could not save the thumbnail: ${error.message}`);
      }
      if (videoThumbUrl) await removeFromBucket(videoThumbUrl, "vendor-branding");
      setVideoThumbUrl(up.publicUrl);
    } catch (e: any) {
      Alert.alert("Thumbnail upload failed", e?.message || "Please try again.");
    } finally {
      setThumbBusy(false);
    }
  };
  const removeThumbnail = () => {
    if (!videoRecordId || !videoThumbUrl || thumbBusy) return;
    Alert.alert("Remove thumbnail?", "The first frame of your video will be shown instead.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        setThumbBusy(true);
        try {
          const { error } = await supabase.from("vendor_media").update({ thumbnail_url: null }).eq("id", videoRecordId);
          if (error) { Alert.alert("Error", `Could not remove thumbnail: ${error.message}`); return; }
          await removeFromBucket(videoThumbUrl, "vendor-branding");
          setVideoThumbUrl(null);
        } finally {
          setThumbBusy(false);
        }
      } },
    ]);
  };

  const deleteVideo = () => {
    if (!vendor || !videoUrl || !videoRecordId) return;
    Alert.alert("Delete this video?", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        await removeFromBucket(videoUrl, "vendor-videos");
        if (videoThumbUrl) await removeFromBucket(videoThumbUrl, "vendor-branding");
        const { error } = await supabase.from("vendor_media").delete().eq("id", videoRecordId);
        if (error) { Alert.alert("Error", `Could not remove video: ${error.message}`); return; }
        setVideoUrl(null);
        setVideoRecordId(null);
        setVideoThumbUrl(null);
      } },
    ]);
  };
  const visiblePortfolio = showAllPortfolio ? portfolioItems : portfolioItems.slice(0, 3);

  return (
    <KeyboardAwareScroll ref={scrollRef} refreshControl={refreshControl} style={styles.container} contentContainerStyle={{ paddingBottom: 60 }}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>‹ Back</Text>
        </TouchableOpacity>
        <SpotlightMark size={20} />
        <AccountMenu />
      </View>

      {/* COVER */}
      <View style={styles.cover}>
        {vendor.cover_url ? <Image source={{ uri: vendor.cover_url }} style={styles.coverImg} /> : <View style={styles.coverPlaceholder} />}
        {isOwner && (
          <View style={styles.coverActions}>
            <TouchableOpacity style={styles.editChip} onPress={changeCover} disabled={coverBusy}>
              <FontAwesome6 name="camera" size={12} color={colors.primary} />
              <Text style={styles.editChipText}>{vendor.cover_url ? "Change cover" : "Add cover"}</Text>
            </TouchableOpacity>
            {!!vendor.cover_url && (
              <TouchableOpacity style={styles.editChip} onPress={removeCover} disabled={coverBusy}>
                <FontAwesome6 name="trash" size={12} color={colors.error} />
              </TouchableOpacity>
            )}
          </View>
        )}
        {coverBusy && <View style={styles.busyOverlay}><ActivityIndicator color={colors.primary} /></View>}
      </View>

      <View style={styles.content} onLayout={(e) => { contentY.current = e.nativeEvent.layout.y; }}>
        {/* PROFILE BANNER: logo, name, category, reviews, address and social links
            in one horizontal card, the way the website shows it. */}
        <View style={styles.bannerCard}>
          <View style={styles.bannerLogoWrap}>
            <ThumbImage
              uri={vendor.logo_url || "https://spotlightdirectories.com/images/default-vendor-logo.png"}
              style={styles.bannerLogo}
            />
            {isOwner && (
              <TouchableOpacity style={styles.logoEdit} onPress={logoMenu} disabled={logoBusy}>
                {logoBusy ? <ActivityIndicator size="small" color={colors.black} /> : <FontAwesome6 name="pen" size={10} color={colors.black} />}
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.bannerText}>
            <View style={styles.nameRow}>
              <Text style={styles.bannerName} numberOfLines={1}>{vendor.name}</Text>
              <FounderBadge show={vendor.is_founder} size={18} />
              <Badge status={vendor.verification_status} />
            </View>
            <View style={styles.bannerMeta}>
              <View style={styles.bannerRating}>
                <FontAwesome6 name="star" size={10} color={colors.primary} solid />
                <Text style={[styles.bannerSmall, { color: colors.white, fontWeight: "600" }]}>{Number(vendor.average_rating || 0).toFixed(1)} ({vendor.reviews_count || 0})</Text>
              </View>
            </View>
            <Text style={styles.bannerAddress} numberOfLines={2}>{vendor.address}</Text>
            {(socialLinks.length > 0 || isOwner) && (
              <View style={styles.bannerSocialRow}>
                {socialLinks.map((link) =>
                  // 2026-11: the free plan has no links; existing ones are shown but not clickable.
                  vendor.plan_tier === "free" ? (
                    <View key={link.id} style={[styles.bannerSocialIcon, { opacity: 0.6 }]}>
                      <FontAwesome6 name={SOCIAL_ICON_MAP[link.platform] || "link"} size={12} color={colors.white} />
                    </View>
                  ) : (
                    <TouchableOpacity key={link.id} style={styles.bannerSocialIcon} onPress={() => { logEvent("external_visit"); Linking.openURL(link.url); }}>
                      <FontAwesome6 name={SOCIAL_ICON_MAP[link.platform] || "link"} size={12} color={colors.white} />
                    </TouchableOpacity>
                  )
                )}
                {isOwner && (
                  <TouchableOpacity style={styles.socialEdit} onPress={() => setSocialOpen(true)}>
                    <FontAwesome6 name={socialLinks.length ? "pen" : "plus"} size={10} color={colors.primary} />
                    <Text style={styles.editChipText}>{socialLinks.length ? "Edit links" : "Add social links"}</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        </View>
        {isOwner && (
          <Modal visible={socialOpen} animationType="slide" transparent onRequestClose={() => setSocialOpen(false)}>
            <KeyboardAvoidingView style={styles.ownerOverlay} behavior="padding">
              <View style={styles.modalSheet}>
                <View style={styles.modalHeader}>
                  <Text style={styles.sectionTitle}>Social links</Text>
                  <TouchableOpacity onPress={() => setSocialOpen(false)}><Text style={styles.backText}>Done</Text></TouchableOpacity>
                </View>
                <Text style={styles.emptyText}>
                  {effectiveSocialLimit === 0
                    ? "Social links aren't included in your current plan. Upgrade by logging in to your account on the web to add them."
                    : `${socialLinks.length} of ${effectiveSocialLimit === Infinity ? "unlimited" : effectiveSocialLimit} used`}
                </Text>
                {socialLinks.map((link) => (
                  <View key={link.id} style={styles.socialListRow}>
                    <FontAwesome6 name={SOCIAL_ICON_MAP[link.platform] || "link"} size={16} color={colors.white} />
                    <Text style={styles.socialListUrl} numberOfLines={1}>{link.url}</Text>
                    <TouchableOpacity onPress={() => deleteSocial(link.id)}><FontAwesome6 name="trash" size={14} color={colors.error} /></TouchableOpacity>
                  </View>
                ))}
                {effectiveSocialLimit > socialLinks.length && (
                  <>
                    <View style={styles.platformRow}>
                      {SOCIAL_PLATFORMS.map((pl) => (
                        <TouchableOpacity key={pl.key} style={[styles.platformChip, newPlatform === pl.key && styles.platformChipOn]} onPress={() => setNewPlatform(pl.key)}>
                          <Text style={[styles.platformText, newPlatform === pl.key && { color: colors.primary, fontWeight: "700" }]}>{pl.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TextInput style={styles.socialInput} value={newSocialUrl} onChangeText={setNewSocialUrl} autoCapitalize="none" autoCorrect={false}
                      keyboardType="url" placeholder="Paste your link, e.g. instagram.com/yourbusiness" placeholderTextColor={colors.textSecondary} />
                    <TouchableOpacity style={[styles.ownerBtn, { alignSelf: "stretch", justifyContent: "center", marginTop: 12 }, socialBusy && { opacity: 0.6 }]} onPress={addSocial} disabled={socialBusy}>
                      <Text style={styles.ownerBtnText}>{socialBusy ? "Adding..." : "Add link"}</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </KeyboardAvoidingView>
          </Modal>
        )}

        {/* QUICK ACTIONS */}
        <View style={styles.actionsRow}>
          {vendor.whatsapp && (
            <TouchableOpacity style={styles.action} onPress={() => { logEvent("whatsapp_click"); Linking.openURL(`https://wa.me/${vendor.whatsapp}`); }}>
              <FontAwesome6 name="whatsapp" size={18} color={colors.white} />
              <Text style={styles.actionText}>WhatsApp</Text>
            </TouchableOpacity>
          )}
          {(vendor.phone || vendor.whatsapp) && (
            <TouchableOpacity style={styles.action} onPress={() => { logEvent("phone_click"); Linking.openURL(`tel:${vendor.phone || vendor.whatsapp}`); }}>
              <FontAwesome6 name="phone" size={16} color={colors.white} />
              <Text style={styles.actionText}>Call</Text>
            </TouchableOpacity>
          )}
          {mapHref && (
            <TouchableOpacity style={styles.action} onPress={() => { logEvent("direction_click"); Linking.openURL(mapHref); }}>
              <FontAwesome6 name="location-arrow" size={16} color={colors.white} />
              <Text style={styles.actionText}>Directions</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.action} onPress={goToCatalog}>
            <FontAwesome6 name="book-open" size={16} color={colors.white} />
            <Text style={styles.actionText}>Catalog</Text>
          </TouchableOpacity>
          {favoriteVisible && (
            <TouchableOpacity style={styles.action} onPress={toggleFavorite} disabled={favoriteBusy}>
              <FontAwesome6 name="heart" size={16} color={isFavorited ? colors.primary : colors.white} solid={isFavorited} />
              <Text style={styles.actionText}>{isFavorited ? "Saved" : "Save"}</Text>
            </TouchableOpacity>
          )}
          {!isOwner && visitAllowed && (
            <TouchableOpacity style={[styles.action, styles.actionVisit]} onPress={openVisitModal}>
              <FontAwesome6 name="shield-heart" size={16} color={colors.white} />
              <Text style={styles.actionText}>Request a Visit</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* ABOUT */}
        <View style={styles.sectionCard}>
          <View style={styles.aboutHeader}>
            <Text style={styles.sectionTitle}>About the Business</Text>
            {isOwner && !editingAbout && (
              <TouchableOpacity style={styles.editChip} onPress={startEditAbout}>
                <FontAwesome6 name="pen" size={11} color={colors.primary} />
                <Text style={styles.editChipText}>Edit</Text>
              </TouchableOpacity>
            )}
          </View>
          {editingAbout ? (
            <>
              <TextInput style={styles.aboutInput} value={aboutDraft} onChangeText={setAboutDraft} multiline autoFocus
                placeholder="Tell customers about your business..." placeholderTextColor={colors.textSecondary} />
              {(() => {
                const lim = DESCRIPTION_WORD_LIMITS[vendor.plan_tier] ?? 100;
                const w = aboutDraft.trim() ? aboutDraft.trim().split(/\s+/).length : 0;
                return <Text style={[styles.emptyText, w > lim && { color: colors.error }]}>{w} / {lim} words</Text>;
              })()}
              <View style={styles.ownerBtnRow}>
                <TouchableOpacity style={[styles.ownerBtn, savingAbout && { opacity: 0.6 }]} onPress={saveAbout} disabled={savingAbout}>
                  <Text style={styles.ownerBtnText}>{savingAbout ? "Saving..." : "Save"}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.ownerBtn} onPress={() => setEditingAbout(false)}>
                  <Text style={styles.ownerBtnText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : plainDescription ? (
            <Text style={styles.aboutText}>{plainDescription}</Text>
          ) : (
            <Text style={styles.emptyText}>No description added yet.</Text>
          )}
          {(vendor.open_time || vendor.close_time) && (
            <View style={styles.contactRow}>
              <FontAwesome6 name="clock" size={13} color={colors.textSecondary} />
              <View style={{ marginLeft: 8 }}>
                <Text style={[styles.contactText, styles.hoursText]}><Text style={styles.hoursHighlight}>Opens</Text> {formatTime(vendor.open_time)} • <Text style={styles.hoursHighlight}>Closes</Text> {formatTime(vendor.close_time)}</Text>
                {vendor.business_days && <Text style={styles.contactSubtext}>{vendor.business_days.split(",").join(" • ")}</Text>}
              </View>
            </View>
          )}
          {(vendor.phone || vendor.whatsapp || vendor.telephone) && (
            <View style={styles.contactRow}>
              <FontAwesome6 name="phone" size={13} color={colors.textSecondary} />
              <Text style={[styles.contactText, { marginLeft: 8 }]}>{vendor.phone || vendor.whatsapp || vendor.telephone}</Text>
            </View>
          )}
          {vendor.email && (
            <View style={styles.contactRow}>
              <FontAwesome6 name="envelope" size={13} color={colors.textSecondary} />
              <Text style={[styles.contactText, { marginLeft: 8 }]}>{vendor.email}</Text>
            </View>
          )}
        </View>

        {/* BUSINESS VIDEO — placed above Portfolio so visitors see it early */}
        {videoUrl && !isOwner && (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Business Video</Text>
            <VendorVideoPlayer uri={videoUrl} posterUrl={videoThumbUrl} onFirstPlay={() => logEvent("video_play")} />
          </View>
        )}

        {/* OWNER: BUSINESS VIDEO */}
        {isOwner && (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Business Video</Text>
            {!ownerVideoLimits.allowed ? (
              <>
                <Text style={styles.aboutText}>Video isn't included in the Free plan. Upgrade your plan by logging in to your account on the web to add a short business video.</Text>
              </>
            ) : (
              <>
                <Text style={styles.aboutText}>Choose any video from your phone, up to {ownerVideoLimits.maxDuration} seconds. We automatically resize it to 720p (up to {Math.round(ownerVideoLimits.maxSize / 1048576)}MB) for you.</Text>
                <Text style={styles.aboutText}>Tip: for the best look on computers, hold your phone sideways when recording.</Text>
                {!!videoUrl && <VendorVideoPlayer key={videoRecordId || videoUrl} uri={videoUrl} posterUrl={videoThumbUrl} />}
                {videoBusy ? (
                  <View style={styles.videoBusy}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={styles.emptyText}>{videoStatus || "Uploading video..."} Please keep the app open.</Text>
                  </View>
                ) : (
                  <View style={styles.ownerBtnRow}>
                    <TouchableOpacity style={styles.ownerBtn} onPress={uploadVideo}>
                      <FontAwesome6 name="video" size={12} color={colors.black} />
                      <Text style={styles.ownerBtnText}>{videoUrl ? "Replace video" : "Add video"}</Text>
                    </TouchableOpacity>
                    {!!videoUrl && (
                      <TouchableOpacity style={[styles.ownerBtn, styles.ownerBtnDanger]} onPress={deleteVideo}>
                        <Text style={[styles.ownerBtnText, { color: colors.error }]}>Delete</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {!!videoUrl && !videoBusy && (
                  <>
                    <Text style={[styles.aboutText, { marginTop: 12 }]}>Thumbnail: a catchy picture shown before your video plays (JPG or PNG). If you skip it, the first frame of your video is used.</Text>
                    {thumbBusy ? (
                      <View style={styles.videoBusy}><ActivityIndicator color={colors.primary} /></View>
                    ) : (
                      <View style={styles.ownerBtnRow}>
                        <TouchableOpacity style={styles.ownerBtn} onPress={changeThumbnail}>
                          <FontAwesome6 name="image" size={12} color={colors.black} />
                          <Text style={styles.ownerBtnText}>{videoThumbUrl ? "Replace thumbnail" : "Add thumbnail"}</Text>
                        </TouchableOpacity>
                        {!!videoThumbUrl && (
                          <TouchableOpacity style={[styles.ownerBtn, styles.ownerBtnDanger]} onPress={removeThumbnail}>
                            <Text style={[styles.ownerBtnText, { color: colors.error }]}>Remove</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    )}
                  </>
                )}
              </>
            )}
          </View>
        )}

        {/* PORTFOLIO — Slice 3, Service/Hybrid vendors only */}
        {(vendor.business_type === "service" || vendor.business_type === "hybrid") && portfolioItems.length > 0 && (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Portfolio</Text>
            <Text style={styles.mediaHint}>A look at past work — completed projects for previous clients.</Text>

            {visiblePortfolio.map((item) => {
              const rec = portfolioRecs[item.id];
              const displayName = rec ? rec.recommender_name : item.client_name;
              const initials = initialsOf(displayName || item.title || "");
              return (
                <View key={item.id} style={styles.portfolioRow}>
                  <View style={styles.portfolioHeader}>
                    <View style={styles.portfolioAvatar}><Text style={styles.portfolioAvatarText}>{initials}</Text></View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={styles.portfolioTitle}>{item.title}</Text>
                      {item.completed_on && <Text style={styles.portfolioDate}>Completed: {formatCompletedDate(item.completed_on)}</Text>}
                      {displayName && (
                        <View style={styles.portfolioNameRow}>
                          <Text style={styles.portfolioDate}>
                            {displayName}{rec?.recommender_company ? ` · ${rec.recommender_company}` : ""}
                          </Text>
                          {rec && (
                            <View style={styles.verifiedPill}>
                              <FontAwesome6 name="circle-check" size={10} color={colors.success} solid />
                              <Text style={styles.verifiedPillText}>Verified</Text>
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  </View>
                  {item.description && <Text style={styles.portfolioDescription}>{item.description}</Text>}
                  {rec && (
                    <View style={styles.portfolioQuote}>
                      <Text style={styles.portfolioQuoteLabel}>
                        <FontAwesome6 name="quote-left" size={10} color={colors.primary} />  Client recommendation
                      </Text>
                      <Text style={styles.portfolioQuoteText}>&ldquo;{rec.message}&rdquo;</Text>
                    </View>
                  )}
                </View>
              );
            })}

            {portfolioItems.length > 3 && (
              <TouchableOpacity style={styles.viewAllBtn} onPress={() => setShowAllPortfolio((v) => !v)}>
                <Text style={styles.viewAllText}>{showAllPortfolio ? "Show less" : `See More (${portfolioItems.length - 3} more)`}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* PRODUCTS & SERVICES */}
        {(visibleProducts.length > 0 || visibleServices.length > 0) && (
          <View style={styles.sectionCard} onLayout={(e) => { catalogY.current = e.nativeEvent.layout.y; }}>
            <Text style={styles.sectionTitle}>Products & Services</Text>
            {visibleProducts.length > 0 && (
              <>
                <Text style={styles.subheading}>Products</Text>
                <View style={styles.productGrid}>
                  {visibleProducts.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={styles.productCard}
                      onPress={() => navigation.navigate("ProductDetail", { vendorSlug: vendor.slug, productSlug: p.slug })}
                    >
                      <ThumbImage uri={p.primary_image_url || "https://spotlightdirectories.com/images/spotlightlogo-512.png"} style={styles.productImage} />
                      {p.display_subcategory ? <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 4 }} numberOfLines={1}>{p.display_subcategory}</Text> : null}
                      <Text style={styles.productName} numberOfLines={2}>{p.product_name}</Text>
                      {branchViewId == null && availableAtLabel(p.available_location_ids) ? <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 2 }} numberOfLines={2}>Available at: {availableAtLabel(p.available_location_ids)}</Text> : null}
                      <Text style={styles.productPrice}>₦{Number(p.price || 0).toLocaleString()}</Text>
                      {vendor.is_sponsored && <Text style={styles.sponsoredTag}>SPONSORED</Text>}
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
            {visibleServices.length > 0 && (
              <>
                <Text style={[styles.subheading, { marginTop: visibleProducts.length > 0 ? 20 : 0 }]}>Services</Text>
                {visibleServices.map((s) => (
                  <TouchableOpacity
                    key={s.id}
                    style={styles.serviceCard}
                    onPress={() => navigation.navigate("ServiceDetail", { vendorSlug: vendor.slug, serviceSlug: s.slug })}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 }}>
                      <ThumbImage uri={s.representative_image_url || "https://spotlightdirectories.com/images/spotlightlogo-512.png"} style={styles.serviceImage} />
                      <Text style={[styles.serviceName, { flex: 1 }]}>{s.service_name}</Text>
                    </View>
                    {branchViewId == null && availableAtLabel(s.available_location_ids) ? <Text style={{ color: colors.textSecondary, fontSize: 11, marginBottom: 4 }}>Available at: {availableAtLabel(s.available_location_ids)}</Text> : null}
                    {s.short_description && <Text style={styles.serviceDescription} numberOfLines={2}>{s.short_description}</Text>}
                    <Text style={styles.serviceDescription}>Starting from <Text style={styles.servicePrice}>₦{Number(s.starting_price || 0).toLocaleString()}</Text></Text>
                  </TouchableOpacity>
                ))}
              </>
            )}
          </View>
        )}

        {/* REVIEWS */}
        <View style={styles.reviewsHeader}>
          <Text style={styles.sectionTitle}>Reviews</Text>
          <TouchableOpacity style={styles.rateBtn} onPress={openReviewModal}>
            <Text style={styles.rateBtnText}>Rate</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.reviewsSummary}>
          <View style={{ flexDirection: "row", gap: 3 }}>
            {[0, 1, 2, 3, 4].map((i) => {
              const r = Number(vendor.average_rating || 0);
              const frac = r - i;
              if (frac >= 0.75) return <FontAwesome6 key={i} name="star" size={18} color={colors.primary} solid />;
              if (frac >= 0.25) return <FontAwesome6 key={i} name="star-half-stroke" size={18} color={colors.primary} solid />;
              return <FontAwesome6 key={i} name="star" size={18} color="#3a3a3a" solid />;
            })}
          </View>
          <Text style={styles.reviewsSummaryText}>{Number(vendor.average_rating || 0).toFixed(1)} ({vendor.reviews_count || 0} Reviews)</Text>
        </View>
        {reviews.length === 0 ? (
          <Text style={styles.emptyText}>No reviews yet. Be the first to leave one.</Text>
        ) : (
          reviews.map((r, i) => (
            <View key={i} style={styles.reviewCard}>
              <View style={styles.reviewTop}>
                <View style={styles.reviewAvatar}>
                  <Text style={styles.reviewAvatarText}>{initialsOf(r.reviewer_name || "")}</Text>
                </View>
                <View style={styles.reviewMeta}>
                  <Text style={styles.reviewerName}>{r.reviewer_name || "Anonymous Reviewer"}</Text>
                  {r.customer_id ? (
                    <View style={styles.reviewVerifiedPill}>
                      <FontAwesome6 name="circle-check" size={10} color={colors.success} solid />
                      <Text style={styles.reviewVerifiedText}>Verified Customer</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.reviewDate}>{getRelativeDate(r.created_at)}</Text>
              </View>
              <Text style={styles.reviewText}>{r.review_text}</Text>
              {!isOwner && r.id ? (
                <View style={{ alignItems: "flex-end", marginTop: 8 }}>
                  <ReportLink label="Report review" onPress={() => setReportTarget({ type: "review", id: r.id, what: "this review" })} />
                </View>
              ) : null}
            </View>
          ))
        )}

        {!isOwner && vendor?.id ? (
          <View style={{ alignItems: "center", marginVertical: 14 }}>
            <ReportLink label="Report this business" onPress={() => setReportTarget({ type: "vendor", id: vendor.id, what: "this business" })} />
          </View>
        ) : null}
        {reportTarget ? (
          <ReportModal
            visible
            onClose={() => setReportTarget(null)}
            targetType={reportTarget.type}
            targetId={reportTarget.id}
            vendorId={vendor?.id}
            what={reportTarget.what}
          />
        ) : null}

        {/* SIMILAR BUSINESSES — Slice 3 */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Explore Similar Businesses</Text>
          {!similarLoaded ? (
            <Text style={styles.emptyText}>Similar businesses will appear here.</Text>
          ) : similarBusinesses.length > 0 ? (
            <View style={styles.similarGrid}>
              {similarBusinesses.map((b) => (
                <TouchableOpacity
                  key={b.id}
                  style={styles.similarCard}
                  onPress={() => navigation.navigate("VendorProfile", { slug: b.slug })}
                >
                  <ThumbImage uri={b.logo_url || "https://spotlightdirectories.com/images/default-vendor-logo.png"} style={styles.similarLogo} />
                  <View style={styles.similarNameRow}>
                    <Text style={styles.similarName} numberOfLines={1}>{b.name}</Text>
                    <FounderBadge slug={b.slug} size={12} />
                    <SmallBadge status={b.verification_status} />
                  </View>
                  <Text style={styles.similarRating}>★ {Number(b.average_rating || 0).toFixed(1)} ({b.reviews_count || 0})</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>

        {/* BRANCHES — Slice 3, read-only */}
        {branches.length > 0 && (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Branches</Text>
            {branches.map((branch) => (
              <View key={branch.id} style={styles.branchItem}>
                <Text style={styles.branchName}>{branch.branch_name || ""}</Text>
                <Text style={styles.branchAddress}>{branch.address || ""}</Text>
                {branch.latitude && branch.longitude && (
                  <TouchableOpacity onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${branch.latitude},${branch.longitude}`)}>
                    <Text style={styles.branchMapLink}>View on Map</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        )}
      </View>

      {/* VISIT REQUEST MODAL */}
      <Modal visible={visitModalOpen} animationType="slide" transparent onRequestClose={() => setVisitModalOpen(false)}>
        <KAV style={styles.modalOverlay} behavior="padding">
          <ScrollView style={[styles.modalCard, { flexGrow: 0 }]} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
            {visitSubmitted ? (
              <>
                <Text style={styles.modalTitle}>Request Sent</Text>
                <Text style={styles.modalText}>{vendor.name} will confirm your name and phone number before coming.</Text>
                <TouchableOpacity style={[styles.modalSubmitBtn, { flex: 0, minHeight: 48, justifyContent: "center", alignSelf: "stretch", marginTop: 8 }]} onPress={() => setVisitModalOpen(false)}>
                  <Text style={styles.modalSubmitText}>Done</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.modalTitle}>Request a Visit</Text>
                <Text style={styles.modalLabel}>Your phone number</Text>
                <TextInput style={styles.modalInput} value={visitPhone} onChangeText={setVisitPhone} placeholder="+2348021234567" placeholderTextColor={colors.textSecondary} keyboardType="phone-pad" />
                <Text style={styles.modalLabel}>Location / address</Text>
                <TextInput style={styles.modalInput} value={visitLocation} onChangeText={setVisitLocation} placeholder="e.g. Off Admiralty Way, Lekki" placeholderTextColor={colors.textSecondary} />
                <Text style={styles.modalLabel}>What do you need? (optional)</Text>
                <TextInput style={[styles.modalInput, { height: 80 }]} value={visitMessage} onChangeText={setVisitMessage} multiline placeholderTextColor={colors.textSecondary} />
                <View style={styles.modalActions}>
                  <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setVisitModalOpen(false)}><Text style={styles.modalCancelText}>Cancel</Text></TouchableOpacity>
                  <TouchableOpacity style={styles.modalSubmitBtn} onPress={submitVisit} disabled={submittingVisit}>
                    <Text style={styles.modalSubmitText}>{submittingVisit ? "Sending..." : "Send Request"}</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </ScrollView>
        </KAV>
      </Modal>

      {/* REVIEW MODAL */}
      <Modal visible={reviewModalOpen} animationType="slide" transparent onRequestClose={() => setReviewModalOpen(false)}>
        <KAV style={styles.modalOverlay} behavior="padding">
          <ScrollView style={[styles.modalCard, { flexGrow: 0 }]} keyboardShouldPersistTaps="handled" bounces={false}>
            <Text style={styles.modalTitle}>Leave a Review</Text>
            <View style={styles.starPicker}>
              {[1, 2, 3, 4, 5].map((n) => (
                <TouchableOpacity key={n} onPress={() => setReviewRating(n)}>
                  <FontAwesome6 name="star" size={26} color={n <= reviewRating ? colors.primary : colors.border} solid={n <= reviewRating} style={{ marginHorizontal: 3 }} />
                </TouchableOpacity>
              ))}
            </View>
            <TextInput style={styles.modalInput} value={reviewerName} onChangeText={setReviewerName} placeholder="Your name" placeholderTextColor={colors.textSecondary} editable={!reviewingCustomer} />
            <TextInput style={styles.modalInput} value={reviewerEmail} onChangeText={setReviewerEmail} placeholder="Your email" placeholderTextColor={colors.textSecondary} editable={!reviewingCustomer} keyboardType="email-address" />
            <TextInput style={[styles.modalInput, { height: 90 }]} value={reviewText} onChangeText={setReviewText} placeholder="Write your review..." placeholderTextColor={colors.textSecondary} multiline />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setReviewModalOpen(false)}><Text style={styles.modalCancelText}>Cancel</Text></TouchableOpacity>
              <TouchableOpacity style={styles.modalSubmitBtn} onPress={submitReview} disabled={submittingReview}>
                <Text style={styles.modalSubmitText}>{submittingReview ? "Submitting..." : "Submit Review"}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KAV>
      </Modal>
    </KeyboardAwareScroll>
  );
}

const styles = StyleSheet.create({
  coverActions: { position: "absolute", right: 10, bottom: 10, flexDirection: "row", gap: 8 },
  editChip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(0,0,0,0.75)", borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12 },
  editChipText: { color: colors.primary, fontSize: 12, fontWeight: "600" },
  busyOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" },
  logoEdit: { position: "absolute", right: -4, bottom: -4, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  socialEdit: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.primary, borderRadius: 999, paddingHorizontal: 12, height: 32 },
  ownerOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "flex-end" },
  modalSheet: { backgroundColor: "#141414", borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, paddingBottom: 40 },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  socialListRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border },
  socialListUrl: { flex: 1, color: colors.textSecondary, fontSize: 13 },
  platformRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 16 },
  platformChip: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingVertical: 7, paddingHorizontal: 14, backgroundColor: "#0d0d0d" },
  platformChipOn: { borderColor: colors.primary, backgroundColor: "#2a2400" },
  platformText: { color: colors.textSecondary, fontSize: 13 },
  socialInput: { backgroundColor: "#0d0d0d", borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.white, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginTop: 12 },
  aboutHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  aboutInput: { backgroundColor: "#0d0d0d", borderWidth: 1, borderColor: colors.border, borderRadius: 8, color: colors.white, padding: 12, fontSize: 14, minHeight: 140, textAlignVertical: "top", marginTop: 10 },
  ownerBtnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  ownerBtn: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.primary, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 18 },
  ownerBtnDanger: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.error },
  ownerBtnText: { color: colors.black, fontSize: 13, fontWeight: "700" },
  videoBusy: { alignItems: "center", gap: 10, paddingVertical: 20 },
  container: { flex: 1, backgroundColor: colors.dark },
  center: { flex: 1, backgroundColor: colors.dark, alignItems: "center", justifyContent: "center" },
  emptyText: { color: colors.textSecondary, fontSize: 13, textAlign: "center", marginTop: 12 },

  cover: { height: 160, width: "100%", backgroundColor: "#1a1a1a", overflow: "hidden", alignItems: "center", justifyContent: "center" },
  coverImg: { width: "100%", height: "100%", resizeMode: "cover" },
  coverPlaceholder: { width: "100%", height: "100%", backgroundColor: "#1a1a1a" },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingTop: 50, paddingBottom: 10 },
  backText: { color: colors.primary, fontSize: 15 },

  content: { padding: 20, paddingTop: 0, marginTop: -22 },
  bannerCard: { flexDirection: "row", alignItems: "stretch", backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 5 },
  bannerLogoWrap: { width: 84, minHeight: 84 },
  bannerLogo: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: 12, backgroundColor: colors.dark, resizeMode: "cover" },
  bannerText: { flex: 1, marginLeft: 10, marginRight: 4, paddingVertical: 2, justifyContent: "center", gap: 2 },
  bannerName: { flexShrink: 1, color: colors.white, fontSize: 15, fontWeight: "700" },
  bannerMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10 },
  bannerRating: { flexDirection: "row", alignItems: "center", gap: 4 },
  bannerSmall: { color: colors.textSecondary, fontSize: 11 },
  bannerAddress: { color: colors.textSecondary, fontSize: 11, lineHeight: 14 },
  bannerSocialRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 2 },
  bannerSocialIcon: { width: 24, height: 24, borderRadius: 12, backgroundColor: "#1f2937", alignItems: "center", justifyContent: "center" },
  heroRow: { flexDirection: "row", alignItems: "flex-end" },
  logo: { width: 64, height: 64, borderRadius: 12, borderWidth: 2, borderColor: colors.dark, backgroundColor: colors.dark, resizeMode: "cover", overflow: "hidden" },
  logoPlaceholder: { width: 64, height: 64, borderRadius: 12, borderWidth: 2, borderColor: colors.dark, backgroundColor: "#141414", alignItems: "center", justifyContent: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { color: colors.white, fontSize: 18, fontWeight: "700" },
  category: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },

  ratingRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12 },
  ratingText: { color: colors.textSecondary, fontSize: 13 },
  address: { color: colors.textSecondary, fontSize: 13, marginTop: 6 },

  socialRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  socialIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: "#1f2937", alignItems: "center", justifyContent: "center" },

  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
  action: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14 },
  actionVisit: { borderColor: colors.primary },
  actionText: { color: colors.white, fontSize: 12, fontWeight: "600" },

  sectionCard: { backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 16, marginTop: 24 },
  sectionTitle: { color: colors.white, fontSize: 16, fontWeight: "700" },
  aboutText: { color: colors.textSecondary, fontSize: 13, lineHeight: 20, marginTop: 10 },
  contactRow: { flexDirection: "row", alignItems: "center", marginTop: 14 },
  contactText: { color: colors.white, fontSize: 13 },
  hoursText: { fontWeight: "600" },
  hoursHighlight: { color: colors.primary, fontWeight: "700" },
  contactSubtext: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },

  mediaHint: { color: colors.textSecondary, fontSize: 12, marginTop: 6, marginBottom: 14 },
  portfolioRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14, marginTop: 14 },
  portfolioHeader: { flexDirection: "row", alignItems: "flex-start" },
  portfolioAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  portfolioAvatarText: { color: colors.black, fontWeight: "700", fontSize: 13 },
  portfolioTitle: { color: colors.white, fontSize: 14, fontWeight: "600" },
  portfolioNameRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", marginTop: 2 },
  verifiedPill: { flexDirection: "row", alignItems: "center", gap: 4, marginLeft: 8, borderWidth: 1, borderColor: colors.success, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  verifiedPillText: { color: colors.success, fontSize: 10, fontWeight: "700" },
  portfolioDate: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  portfolioDescription: { color: colors.textSecondary, fontSize: 13, marginTop: 8, lineHeight: 19 },
  portfolioQuote: { backgroundColor: "#0d0d0d", borderRadius: 8, padding: 10, marginTop: 10 },
  portfolioQuoteLabel: { color: colors.primary, fontSize: 11, fontWeight: "700" },
  portfolioQuoteText: { color: colors.textSecondary, fontSize: 12, marginTop: 4, fontStyle: "italic" },
  viewAllBtn: { marginTop: 14, alignItems: "center", paddingVertical: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  viewAllText: { color: colors.primary, fontSize: 13, fontWeight: "600" },

  subheading: { color: colors.white, fontSize: 14, fontWeight: "700", marginTop: 14, marginBottom: 10 },
  productGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  productCard: { width: "47%", backgroundColor: "#0d0d0d", borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 10 },
  productImage: { width: "100%", height: 90, borderRadius: 8, backgroundColor: colors.border, resizeMode: "cover" },
  productName: { color: colors.white, fontSize: 12, fontWeight: "600", marginTop: 8 },
  productPrice: { color: colors.success, fontSize: 12, fontWeight: "700", marginTop: 4 },
  sponsoredTag: { color: colors.primary, fontSize: 9, fontWeight: "700", marginTop: 4 },
  serviceImage: { width: 64, height: 64, borderRadius: 10, backgroundColor: colors.border, resizeMode: "cover" },
  serviceCard: { backgroundColor: "#0d0d0d", borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, marginBottom: 8 },
  serviceName: { color: colors.white, fontSize: 14, fontWeight: "600" },
  serviceDescription: { color: colors.textSecondary, fontSize: 12, marginTop: 4 },
  servicePrice: { color: colors.success, fontSize: 12, fontWeight: "700", marginTop: 6 },
  videoPlayer: { width: "100%", height: 200, borderRadius: 10, backgroundColor: "#000", marginTop: 4, overflow: "hidden" },
  videoOverlay: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.25)" },
  videoPlayBtn: { width: 54, height: 54, borderRadius: 27, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  videoFullBtn: { position: "absolute", right: 10, bottom: 10, width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },

  reviewsSummary: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  reviewsSummaryText: { color: colors.white, fontSize: 15, fontWeight: "700" },
  reviewsHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 24, marginBottom: 12 },
  rateBtn: { backgroundColor: colors.primary, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 16 },
  rateBtnText: { color: colors.black, fontWeight: "700", fontSize: 12 },

  reviewCard: { backgroundColor: "#141414", borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 14, marginBottom: 10 },
  reviewTop: { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  reviewAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", marginRight: 10 },
  reviewAvatarText: { color: "#000", fontWeight: "700", fontSize: 13 },
  reviewMeta: { flex: 1 },
  reviewVerifiedPill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", marginTop: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10, backgroundColor: "rgba(34,197,94,0.15)" },
  reviewVerifiedText: { color: colors.success, fontSize: 10, fontWeight: "600", marginLeft: 4 },
  reviewDate: { color: colors.textSecondary, fontSize: 11, marginLeft: 8 },
  reviewerName: { color: colors.white, fontWeight: "600", fontSize: 14 },
  verifiedTag: { color: colors.primary, fontSize: 11, fontWeight: "600" },
  reviewText: { color: colors.textSecondary, fontSize: 13, marginTop: 6 },

  similarGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 12 },
  similarCard: { width: "30%", backgroundColor: "#0d0d0d", borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 8, alignItems: "center" },
  similarLogo: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.border },
  similarNameRow: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 6 },
  similarName: { color: colors.white, fontSize: 11, fontWeight: "600", maxWidth: 70 },
  similarRating: { color: colors.textSecondary, fontSize: 10, marginTop: 2 },

  branchItem: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, marginTop: 12 },
  branchName: { color: colors.white, fontSize: 14, fontWeight: "600" },
  branchAddress: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  branchMapLink: { color: colors.primary, fontSize: 12, fontWeight: "600", marginTop: 6 },

  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  modalCard: { backgroundColor: colors.dark, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, paddingBottom: 40 },
  modalTitle: { color: colors.white, fontSize: 18, fontWeight: "700", marginBottom: 16 },
  modalText: { color: colors.textSecondary, fontSize: 13, marginBottom: 20 },
  modalLabel: { color: colors.textSecondary, fontSize: 13, marginBottom: 6, marginTop: 12 },
  modalInput: { backgroundColor: "#0d0d0d", borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 12, color: colors.white, fontSize: 14 },
  starPicker: { flexDirection: "row", justifyContent: "center", marginBottom: 16 },
  modalActions: { flexDirection: "row", gap: 10, marginTop: 20 },
  modalCancelBtn: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 14, alignItems: "center" },
  modalCancelText: { color: colors.textSecondary, fontWeight: "600" },
  modalSubmitBtn: { flex: 2, backgroundColor: colors.primary, borderRadius: 8, padding: 14, alignItems: "center" },
  modalSubmitText: { color: colors.black, fontWeight: "700" },
});
