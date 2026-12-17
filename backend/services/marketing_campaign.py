"""Marketing campaign copywriting framework and platform caption generator for ShortsCraft.

Adheres strictly to the marketing-campaign skill standards:
- Positioning before copy
- Specificity over adjectives
- Platform-native distinction (TikTok vs Instagram vs Shorts)
- 5-second test hook
- Earned CTA (never generic "klik link")
- Hard bans on empty buzzwords
"""

from typing import Any, Dict, List
import re

HARD_BANNED_WORDS: List[str] = [
    "game-changing",
    "game changer",
    "revolutionary",
    "revolusioner",
    "in today's competitive landscape",
    "di era lanskap kompetitif hari ini",
    "world-class",
    "cutting-edge",
    "seamless",
    "unleash",
    "elevate",
    "empower",
    "journey",
    "next-level",
    "robust",
]


def sanitize_banned_copy(text: str) -> str:
    """Remove or clean hollow marketing buzzwords banned by the copywriting rules."""
    sanitized = text or ""
    for phrase in HARD_BANNED_WORDS:
        pattern = re.compile(re.escape(phrase), re.IGNORECASE)
        sanitized = pattern.sub("", sanitized)
    sanitized = re.sub(r"\s+", " ", sanitized).strip()
    return sanitized


def get_marketing_campaign_prompt_guidelines() -> str:
    """Return marketing campaign copywriting instructions for LLM prompts."""
    return (
        "MARKETING CAMPAIGN & PLATFORM-NATIVE COPYWRITING GUIDELINES:\n"
        "1. NON-NEGOTIABLES:\n"
        "   - Positioning Before Copy: Every hook and description must anchor on the exact conflict, tension, or relatable problem in the clip.\n"
        "   - Specificity Over Adjectives: Use exact figures, concrete verbs, and specific outcomes. Never use generic praise.\n"
        "   - Platform-Native Distinction: TikTok and Instagram audience behaviors differ sharply; never duplicate copy verbatim.\n"
        "   - 5-Second Test Hook: The opening line must stop scrolling immediately by highlighting relatable friction, surprise, or tension.\n"
        "   - Earned CTA: Calls-to-action must be earned and natural (e.g. asking a thought-provoking question, inviting debate or comments). NEVER use lazy generic commands like 'klik link', 'link in bio', 'learn more', or 'click here'.\n"
        "2. HARD BANS (STRICTLY FORBIDDEN):\n"
        "   - Never use hollow buzzwords: 'game-changing', 'revolutionary', 'in today\\'s competitive landscape', 'world-class', 'cutting-edge', 'seamless', 'unleash', 'elevate', 'journey', 'empower'.\n"
        "   - Never fabricate statistics, claims, or artificial urgency.\n"
        "3. PLATFORM CAPTION SPECIFICATIONS:\n"
        "   - video_description_for_tiktok:\n"
        "     * Sharp 1-2 line hook exposing the core tension or relatable pain point.\n"
        "     * 1 punchy takeaway insight without spoiling the full video payoff.\n"
        "     * Natural earned CTA inviting opinion or comment.\n"
        "     * Exactly 4-5 targeted TikTok hashtags (e.g., #BelajarHidup #MindsetSukses #PengembanganDiri #ShortsViral).\n"
        "   - video_description_for_instagram:\n"
        "     * Micro-blog caption format with clean spacing and line breaks.\n"
        "     * Captivating opening hook that sparks curiosity.\n"
        "     * 2-3 structured key takeaway bullets (using clean dashes or bullet points).\n"
        "     * Thought-provoking question sparking meaningful discussion in the comments.\n"
        "     * Exactly 5-6 relevant, niche-specific hashtags.\n"
        "4. VIRAL TEXT OVERLAY HOOK SPECIFICATION (viral_hook_text):\n"
        "   - Target length: 5-8 words (hard limit: 10 words, 60 characters).\n"
        "   - Exactly 1 relevant emoji (required at end).\n"
        "   - Must follow one of these viral hook playbooks:\n"
        "     * PAIN POINT / CHALLENGE: 'Gak Bisa [Goal]? Coba Trik Ini [Emoji]'\n"
        "     * ACTIONABLE BENEFIT: 'Trik [Hasil Spesifik] Cuma Pakai [Metode] [Emoji]'\n"
        "     * CURIOSITY GAP: 'Rahasia [Topik] yang Jarang Dibahas [Emoji]'\n"
        "     * POV HOOK: 'POV: Cara [Topik/Hasil Relatable] [Emoji]'\n"
        "   - NEVER copy-paste the raw spoken transcript words. Craft a compelling marketing headline!\n"
    )


def generate_platform_captions(
    title: str,
    hook: str,
    blueprint_desc: str = "",
    language: str = "id",
) -> Dict[str, str]:
    """Generate platform-native captions for TikTok and Instagram.

    Returns a dict containing:
      - video_description_for_tiktok
      - video_description_for_instagram
      - viral_hook_text
    """
    clean_title = sanitize_banned_copy(title or "")
    clean_hook = sanitize_banned_copy(hook or "")
    clean_desc = sanitize_banned_copy(blueprint_desc or "")

    is_en = str(language or "id").strip().lower().startswith("en")

    headline = clean_hook if clean_hook else clean_title

    insights: List[str] = []
    if clean_desc:
        raw_parts = [p.strip() for p in re.split(r"[.\n•\-]+", clean_desc) if len(p.strip()) > 10]
        for part in raw_parts:
            if part and part not in insights:
                insights.append(part)
                if len(insights) == 3:
                    break

    if is_en:
        if not insights:
            insights = [
                f"Focus on the root cause behind {clean_title or 'this challenge'}, not just surface symptoms.",
                "Build small, repeatable systems that eliminate friction daily.",
                "Measure real outcomes instead of mistaking activity for progress.",
            ]
        elif len(insights) < 2:
            insights.append("Eliminate friction early so consistency becomes sustainable.")
        elif len(insights) < 3:
            insights.append("Prioritize actionable execution over over-planning.")

        tt_hook = headline if headline else "Stop making this mistake."
        tt_insight = insights[0]
        tt_cta = "Have you noticed this yourself? Drop your thoughts below 👇"
        tt_tags = "#SelfGrowth #ProductivityHacks #MindsetShift #ShortsViral #DailyWisdom"

        tiktok_desc = f"{tt_hook}\n\nKey insight: {tt_insight}\n\n{tt_cta}\n\n{tt_tags}"

        ig_bullets = "\n".join(f"• {pt.rstrip('.')}" for pt in insights[:3])
        ig_question = "Have you experienced this firsthand? Let's discuss in the comments!"
        ig_tags = "#PersonalGrowth #MindsetMatters #ProductivityTips #DailyDiscipline #LifeLessons #ReelsGrowth"

        instagram_desc = (
            f"{headline}\n\n"
            f"Most people get stuck in the exact same loop without addressing the real constraint:\n\n"
            f"{ig_bullets}\n\n"
            f"{ig_question}\n\n"
            f"{ig_tags}"
        )
    else:
        if not insights:
            topic = clean_title if clean_title else "masalah ini"
            insights = [
                f"Fokus ke akar masalah seputar {topic}, bukan sekadar gejala di permukaan.",
                "Bikin sistem kecil yang minim friksi supaya bisa diulang tiap hari.",
                "Ukur progres nyata daripada sibuk tapi jalan di tempat.",
            ]
        elif len(insights) < 2:
            insights.append("Kurangi distraksi sejak awal biar eksekusi jalan otomatis.")
        elif len(insights) < 3:
            insights.append("Utamakan aksi terukur daripada sekadar rencana panjang.")

        tt_hook = headline if headline else "Kenyataan yang jarang dibahas."
        tt_insight = insights[0]
        tt_cta = "Menurutmu cara ini masuk akal atau nggak? Tulis pendapatmu di bawah 👇"
        tt_tags = "#BelajarHidup #MindsetSukses #PengembanganDiri #ShortsViral #EdukasiTikTok"

        tiktok_desc = f"{tt_hook}\n\nInsight inti: {tt_insight}\n\n{tt_cta}\n\n{tt_tags}"

        ig_bullets = "\n".join(f"• {pt.rstrip('.')}" for pt in insights[:3])
        ig_question = "Pernah ngalamin kondisi kayak gini juga? Ceritain pengalamanmu di kolom komentar yuk!"
        ig_tags = "#PengembanganDiri #MindsetBertumbuh #TipsProduktivitas #BelajarBisnis #InspirasiHidup #ReelsIndonesia"

        instagram_desc = (
            f"{headline}\n\n"
            f"Banyak dari kita terjebak di pola yang sama tanpa sadar letak friksi aslinya:\n\n"
            f"{ig_bullets}\n\n"
            f"{ig_question}\n\n"
            f"{ig_tags}"
        )

    fallback = {
        "video_description_for_tiktok": tiktok_desc.strip(),
        "video_description_for_instagram": instagram_desc.strip(),
    }
    if is_en:
        fallback["viral_hook_text"] = f"Key Insight on {clean_title[:30]} 💡" if clean_title else "Crucial Tip You Need to Know 💡"
    else:
        if clean_title:
            fallback["viral_hook_text"] = f"Trik Penting Seputar {clean_title[:30]} 💡"
        else:
            fallback["viral_hook_text"] = "Trik Penting yang Harus Kamu Tahu 💡"

    return fallback


MOTION_CUE_PROMPT = (
    "6. motion_cues: pick the moments of this clip that deserve a kinetic overlay. "
    "Return 1-{max_cues} cues (roughly one per 15 seconds of clip), each an object with:\n"
    '   - "template": pick by content: two numbers compared -> "stat_compare"; '
    'one important number -> "big_number"; steps or tips -> "checklist_steps"; '
    'cause then effect -> "cause_effect"; a strong quote -> "quote_callout"; '
    'a short term or definition -> "mini_callout"; a news or research quote -> "article_highlight"; '
    'technical or CLI -> "terminal_insert"; a speaker intro -> "speaker_strap"; '
    'a short reaction -> "reaction_burst"; a short list of terms -> "icon_grid"; '
    'progress over time -> "timeline_progress"; a percentage -> "donut_progress"; '
    'several bars -> "bar_compare"; a broadcast name strap -> "lower_third"\n'
    '   - "mode": "cutaway" (takes over the whole frame) or "overlay_card" (small card over the video)\n'
    '   - "theme": "warm_light", "clean_dark", "light_grid" or "dark_grid" '
    "(one flat accent per surface, no glow, no neon)\n"
    '   - "personality": "calm", "firm" or "energetic" (one for the whole clip, default "firm")\n'
    '   - "entrance": "rise", "slide_left", "slide_right", "scale_pop" or "mask_wipe"\n'
    '   - "exit": "pull_back", "fade" or "slide_out"\n'
    '   - "start_offset": seconds from the START of the clip, read from the timeline below\n'
    '   - "duration": 3.0 to 5.5s for single-card cues, or dynamic up to 18.0s when paired with '
    '"end_anchor_phrase" + progressive "beats" matching a full spoken idea\n'
    '   - "anchor_phrase": 3-5 consecutive words copied VERBATIM from the sentence that actually '
    "describes the cue's visual topic (never a transition word or the previous topic; wrong: "
    "'Black Swan'; right: 'MSCI bikin kejutan')\n"
    '   - "end_anchor_phrase": optional 3-5 verbatim words where the spoken idea ends so the cue '
    "stays alive until the speaker finishes instead of cutting off early\n"
    '   - "beats": optional list of progressive reveals [{id, anchor_phrase, sfx, kind}] ("beat" or '
    '"micro") spaced <=2.8s apart so elements enter 1-by-1 with speech (zero visual spoiler, '
    "zero dead air). In custom_html JS, anchor GSAP tweens with beatAt(id, fallbackSec).\n"
    '   - "icon", "emoji", "icons": optional. One "icon" id, one "emoji" character, or '
    'up to 6 "icons". Ids: money, chart_up, chart_down, warning, check, cross, brain, clock, '
    "person, people, target, bulb, lock, rocket, fire, heart, question, star, arrow_right, "
    "calendar, book, bank, phone, globe. Or the emoji "
    "\U0001F4B0 \U0001F4C8 \U0001F4C9 \u26A0\uFE0F \u2714\uFE0F \u274C \U0001F9E0 \u23F0 "
    "\U0001F464 \U0001F465 \U0001F3AF \U0001F4A1 \U0001F512 \U0001F680 \U0001F525 "
    "\u2764\uFE0F \u2753 \u2B50 \u279C \U0001F4C5 \U0001F4DA \U0001F3E6 \U0001F4F1 "
    "\U0001F310. An unknown icon is ignored, the cue still shows.\n"
    '   - "data": the template payload. stat_compare {"kicker","left_value","right_value"}, '
    'checklist_steps {"heading","items"}, kinetic_punch {"headline","subline","accent_word"}, '
    'quote_callout {"value","context"}, article_highlight {"source","headline","highlight","body"}, '
    'terminal_insert {"command","lines","success"}, timeline_progress {"kicker","steps","notes"}, '
    'cause_effect {"cause_title","cause_text","effect_title","effect_text"}, '
    'mini_callout {"value","label"}, speaker_strap {"title","subtitle","tag"}, '
    'big_number {"value","label","icon"}, donut_progress {"percent","label","sub"}, '
    'bar_compare {"items":[{"label","value"}]}, icon_grid {"items":[{"icon","label"}]}, '
    'reaction_burst {"text","icon"}, lower_third {"title","subtitle","tag"}\n'
    "   Rhythm: the first 3.5s and the last 1.5s of the clip are speaker only. Never two cues "
    "in a row with the same template, never three in a row with the same mode. Mix cutaway and "
    "overlay_card, at most half of the cues may be cutaway. Not every sentence needs a cue.\n"
    "   Illustrated cues (custom_html): optional \"style\" is \"ink_motion\", \"clay_motion\" or "
    "\"origami\"; pick the style beat by beat (mixed styles are allowed in one clip). Never print "
    "style names (CLAY MOTION, INK MOTION, ORIGAMI) on screen; use story titles instead. Keep pill "
    "text inside 48px horizontal padding. For animated characters, draw a fresh SVG character from "
    "5 attributes (role, emotion, action verb, interactive prop, art style finish) with a nested g "
    "rig: char-body, char-head/eyes, char-arm-action, char-prop, char-fx (use host tl, never "
    "declare const/let/var tl). Put characters or human interactions in at least 2 of 3 cues.\n"
    "   Only use numbers that were actually spoken. Spread the cues out, and never pad the list.\n"
)


def generate_platform_captions_llm(
    title: str,
    hook: str,
    transcript_text: str = "",
    blueprint_desc: str = "",
    language: str = "id",
    motion_cues: bool = False,
    cue_timeline: str = "",
    cue_clip_duration: float = 0.0,
) -> Dict[str, Any]:
    """Generate platform-native titles and captions using fast LLM (Groq Qwen 3.8 27B) with instant rule-based fallback.

    ``motion_cues`` asks the same call for kinetic overlay cues. The raw list is
    returned as-is; the caller sanitizes it against the clip guardrails.
    ``cue_clip_duration`` scales how many cues the model may propose.
    """
    import json
    import os
    try:
        import httpx
    except ImportError:
        httpx = None

    # 1. Base fallback
    fallback = generate_platform_captions(title, hook, blueprint_desc, language)
    first_sentence = (hook or "").split(".")[0].split("?")[0].strip()
    words = first_sentence.split()
    hook_short = " ".join(words[:6]) if len(words) > 7 else first_sentence
    clean_fallback_title = hook_short if hook_short else (title or "Viral Short")
    fallback["video_title_for_youtube_short"] = f"{clean_fallback_title[:60]} #Shorts"
    fallback["video_description_for_youtube"] = f"{fallback.get('video_description_for_tiktok', '')}\n\n#Shorts #YouTubeShorts"

    # 2. Retrieve Groq API key from env or .env files
    groq_key = os.environ.get("GROQ_API_KEY", "").strip()
    if not groq_key:
        env_candidates = [
            os.path.join(os.path.dirname(__file__), ".env"),
            os.path.join(os.path.dirname(__file__), "..", ".env"),
            os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "openshorts", ".env")),
        ]
        for ec in env_candidates:
            if os.path.exists(ec):
                try:
                    with open(ec, "r", encoding="utf-8") as ef:
                        for line in ef:
                            if line.startswith("GROQ_API_KEY="):
                                groq_key = line.split("=", 1)[1].strip().strip('"').strip("'")
                                break
                    if groq_key:
                        break
                except Exception:
                    pass

    if not groq_key or httpx is None:
        return fallback

    # Motion cues add JSON to the answer, so the token budget has to grow with them.
    primary_budget = 3072 if motion_cues else 2048
    fallback_budget = 1400 if motion_cues else 900
    models_to_try = [
        {
            "name": os.environ.get("GROQ_PRIMARY_MODEL", "openai/gpt-oss-120b").strip(),
            "temperature": 1.0,
            "max_completion_tokens": primary_budget,
            "top_p": 1.0,
            "reasoning_effort": "medium"
        },
        {
            "name": os.environ.get("GROQ_FALLBACK_MODEL", "qwen/qwen3.8-27b").strip(),
            "temperature": 0.6,
            "max_tokens": fallback_budget
        }
    ]
    prompt_guidelines = get_marketing_campaign_prompt_guidelines()

    context_text = (transcript_text or hook or title or "").strip()
    if len(context_text) > 1500:
        context_text = context_text[:1500] + "..."

    is_en = str(language or "id").strip().lower().startswith("en")
    lang_str = "English" if is_en else "Bahasa Indonesia"

    required_keys = (
        "viral_hook_text, video_title_for_youtube_short, video_description_for_youtube, "
        "video_description_for_tiktok, video_description_for_instagram"
    )

    system_prompt = (
        f"{prompt_guidelines}\n"
        "You are an elite video marketing copywriter. Based on the spoken transcript and key themes, "
        "generate highly engaging, high-CTR, platform-native titles and captions.\n"
        f"Language requirement: strictly output in {lang_str}.\n"
        "CRITICAL RULES:\n"
        "1. viral_hook_text: 5-8 words viral overlay headline following hook playbooks (curiosity/pain point/benefit) + 1 emoji at end. NEVER raw transcript words.\n"
        "2. video_title_for_youtube_short: must be a catchy, viral, curiosity-driven YouTube Shorts title (5-8 words max, ends with #Shorts).\n"
        "   NEVER use generic template names (e.g. 'Problem & Solution UGC' or 'Viral Hook Highlight'). Make it about the actual topic spoken!\n"
        "3. video_description_for_youtube: 2-3 sentences summarising the actionable takeaway + 3 hashtags including #Shorts.\n"
        "4. video_description_for_tiktok: hook line + 1 takeaway insight + engaging comment question + 5 targeted hashtags.\n"
        "5. video_description_for_instagram: micro-blog format + 3 structured takeaway bullet points + discussion question + 5-6 hashtags.\n"
    )
    if motion_cues:
        # One cue per ~15s of clip: long clips may carry more, short clips less.
        # The sanitizer stays the authority on the real count.
        max_cues = max(2, int(cue_clip_duration // 15)) if cue_clip_duration > 0 else 3
        system_prompt += MOTION_CUE_PROMPT.replace("{max_cues}", str(max_cues))
        required_keys += ", motion_cues"
    system_prompt += f"Return strictly a JSON object with keys: {required_keys}."

    user_prompt = (
        f"Topic / Theme: {title}\n"
        f"Spoken Hook: {hook}\n"
        f"Clip Spoken Transcript:\n\"\"\"\n{context_text}\n\"\"\"\n"
    )
    if motion_cues and cue_timeline:
        user_prompt += (
            "Clip timeline (seconds from the START of the clip):\n"
            f"\"\"\"\n{cue_timeline}\n\"\"\"\n"
        )
    user_prompt += "Generate the complete JSON response now."

    url = "https://api.groq.com/openai/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {groq_key}",
        "Content-Type": "application/json"
    }

    for m in models_to_try:
        model_name = m["name"]
        payload = {
            "model": model_name,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt}
            ],
            "temperature": m.get("temperature", 0.7)
        }
        if "max_completion_tokens" in m:
            payload["max_completion_tokens"] = m["max_completion_tokens"]
        elif "max_tokens" in m:
            payload["max_tokens"] = m["max_tokens"]
        if "top_p" in m:
            payload["top_p"] = m["top_p"]
        if "reasoning_effort" in m:
            payload["reasoning_effort"] = m["reasoning_effort"]

        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(url, headers=headers, json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"]
                    parsed = json.loads(content)
                    if parsed.get("viral_hook_text"):
                        fallback["viral_hook_text"] = parsed["viral_hook_text"].strip()
                    yt_title = (parsed.get("video_title_for_youtube_short") or "").strip()
                    if yt_title:
                        fallback["video_title_for_youtube_short"] = yt_title if "#Shorts" in yt_title else f"{yt_title} #Shorts"
                    if parsed.get("video_description_for_youtube"):
                        fallback["video_description_for_youtube"] = parsed["video_description_for_youtube"].strip()
                    if parsed.get("video_description_for_tiktok"):
                        fallback["video_description_for_tiktok"] = parsed["video_description_for_tiktok"].strip()
                    if parsed.get("video_description_for_instagram"):
                        fallback["video_description_for_instagram"] = parsed["video_description_for_instagram"].strip()
                    raw_cues = parsed.get("motion_cues")
                    if isinstance(raw_cues, list):
                        # Kept raw on purpose: the clip guardrails live in agent_hook.
                        fallback["motion_cues"] = raw_cues
                    print(f"[LLM COPYWRITER] Generated viral social package via Groq ({model_name}): {fallback['video_title_for_youtube_short']}", flush=True)
                    return fallback
                else:
                    print(f"[LLM COPYWRITER WARN] Model {model_name} returned HTTP {resp.status_code}: {resp.text[:100]}. Trying next tier...", flush=True)
        except Exception as err:
            print(f"[LLM COPYWRITER WARN] Model {model_name} failed: {err}. Trying next tier...", flush=True)

    return fallback
