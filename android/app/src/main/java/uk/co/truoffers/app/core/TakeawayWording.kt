package uk.co.truoffers.app.core

/*
 * A takeaway's address and intro, written from its listing as on the website (frontend/lib/takeaway-wording.ts):
 * "1720 Bristol Road South, Rednal, Birmingham, B45 9QD" and "Me 2 You Pizza is a pizza, burger and kebab takeaway in
 * Rednal, Birmingham, offering delivery and collection." A part without data is left out, never guessed.
 */

/** The parts of a listing that say where it is. */
data class ListedAddress(val address: String? = null, val town: String? = null, val city: String? = null, val postcode: String? = null)

data class AddressParts(
    /** Unit, number, street: everything before the area. */
    val street: List<String>,
    /** The part of the city it is in, when that is known: "Rednal". */
    val area: String?,
    /** The city, or the town when it isn't part of one: "Birmingham", "Redditch". */
    val city: String?,
    val postcode: String?,
)

private val SMALL_WORDS = setOf("and", "by", "in", "le", "next", "of", "on", "the", "to", "under", "upon", "with")
private val LOWERCASE_WORD = Regex("""(^|[\s(/\-])([a-z][^\s(/\-]*)""")
private val FOUR_CAPITALS = Regex("[A-Z]{4}")
private val LOWERCASE = Regex("[a-z]")
private val SPACES = Regex("""\s+""")
private val NOT_WORDS = Regex("[^a-z0-9]+")

/** "small heath" → "Small Heath", "stoke-on-trent" → "Stoke-on-Trent", "HIGH STREET" → "High Street". Capitals a word has are kept. */
private fun capitals(text: String): String {
    // All in capitals, and long enough not to be initials
    val quiet = if (FOUR_CAPITALS.containsMatchIn(text) && !LOWERCASE.containsMatchIn(text)) text.lowercase() else text
    return LOWERCASE_WORD.replace(quiet) { match ->
        val (before, word) = match.destructured
        if (before.isNotEmpty() && word in SMALL_WORDS) before + word else before + word.replaceFirstChar { it.uppercaseChar() }
    }
}

private fun words(text: String) = text.lowercase().replace(NOT_WORDS, " ").trim()

/** Whole words only: "Premier Trading Estate" ends "Unit 9b Premier Trading Estate". */
private fun endsWithWords(text: String, end: String) = " ${words(text)}".endsWith(" ${words(end)}")
private fun containsWords(text: String, part: String) = " ${words(text)} ".contains(" ${words(part)} ")

// Counties and countries have no place in a UK postal address
private val COUNTY = Regex(
    """shire$|^(uk|u\.k\.|gb|united kingdom|great britain|england|scotland|wales|northern ireland|cornwall|cumbria|devon|dorset|(county|co\.?) durham|((east|west) )?sussex|essex|greater (london|manchester)|kent|merseyside|(west )?midlands|norfolk|northumberland|rutland|somerset|suffolk|surrey|tyne (and|&) wear)$""",
    RegexOption.IGNORE_CASE,
)

private val ROAD_OR_BUILDING = Regex(
    """\b(road|rd|street|st|lane|ln|avenue|ave|way|middleway|queensway|ringway|drive|dr|close|court|crescent|terrace|parade|row|square|place|gardens|centre|center|precinct|arcade|mall|plaza|market|estate|buildings?|house|works|floor|(retail|business|industrial|trading) park)\.?$""",
    RegexOption.IGNORE_CASE,
)

private val SEPARATORS = Regex("""[,\n]+""")
private val TWO_WORDS_OR_MORE = Regex("""\s\S+\s""")
private val NAME_ONLY = Regex("""^[a-z][a-z'’ \-]+$""", RegexOption.IGNORE_CASE)

/**
 * The listing's address in order, each part once and with capitals. Imported ones repeat the town and postcode, mix
 * their order and have no capitals: "1720 Bristol Road South, rednal,birmingham, Rednal, Rednal".
 */
fun addressParts(place: ListedAddress): AddressParts {
    val listedCity = place.city?.trim()?.ifEmpty { null }
    val postcode = place.postcode?.trim()?.ifEmpty { null }
    val named = capitals(place.town.orEmpty().trim()).ifEmpty { null }
    // "Newcastle" and "Newcastle upon Tyne" are one place, as the listing writes it
    val samePlace = listedCity != null && named != null && (containsWords(named, listedCity) || containsWords(listedCity, named))
    val city = if (samePlace) named else listedCity ?: named
    // The listing's town, inside its city. An import can have the road there instead ("Dartmouth Middleway")
    val inCity = named?.takeIf { it != city }
    val area = inCity?.takeUnless { ROAD_OR_BUILDING.containsMatchIn(it) }
    val places = listOfNotNull(listedCity, city, area)
    val endingPostcode = postcode?.replace(SPACES, "")?.let { compact ->
        Regex("""(^|\s)${compact.map { Regex.escape(it.toString()) }.joinToString("""\s?""")}$""", RegexOption.IGNORE_CASE)
    }

    val street = mutableListOf<String>()
    for (raw in place.address.orEmpty().split(SEPARATORS) + listOfNotNull(inCity.takeIf { area == null })) {
        var part = raw.trim().replace(SPACES, " ")
        // "12 Otley Road Leeds LS6 3HN" in one piece
        if (endingPostcode != null) part = part.replace(endingPostcode, "").trim()
        for (name in places) {
            if (words(part) != words(name) && endsWithWords(part, name) && TWO_WORDS_OR_MORE.containsMatchIn(part.dropLast(name.length))) {
                part = part.dropLast(name.length).trim()
            }
        }
        if (words(part).isEmpty() || places.any { words(it) == words(part) } || (street.isNotEmpty() && COUNTY.containsMatchIn(part))) continue
        if (street.none { endsWithWords(it, part) }) street += capitals(part)
    }

    if (area != null || city == null) return AddressParts(street, area, city, postcode)
    // "12 Otley Road, Headingley" in Leeds: a name on its own after the street is the part of the city
    val last = street.lastOrNull()
    val isArea = last != null && street.size > 1 && NAME_ONLY.matches(last) && last.split(' ').size <= 3 &&
        !ROAD_OR_BUILDING.containsMatchIn(last) && !containsWords(last, city) && street[street.size - 2].any { it in '0'..'9' }
    return if (isArea) AddressParts(street.dropLast(1), last, city, postcode) else AddressParts(street, null, city, postcode)
}

/** "1720 Bristol Road South, Rednal, Birmingham, B45 9QD"; empty when nothing is known. */
fun fullAddress(place: ListedAddress): String {
    val (street, area, city, postcode) = addressParts(place)
    return (street + listOfNotNull(area, city, postcode)).joinToString(", ")
}

// Names of peoples and places, which keep their capital in a sentence. Admins add cuisines, so there are more here than
// the site lists today.
private val PROPER = """
    african american arabian arabic asian bangladeshi bengali brazilian british cantonese caribbean chinese cypriot eastern
    english ethiopian european filipino french german greek indian indonesian iranian iraqi irish italian jamaican japanese
    korean kurdish lebanese malaysian mediterranean mexican middle moroccan nepalese nepali nigerian pakistani persian
    peruvian polish portuguese punjabi romanian russian scottish sichuan singaporean somali spanish sri lankan syrian
    taiwanese thai tibetan turkish vietnamese yemeni
""".trim().split(SPACES).toSet()

// Plurals that don't just lose their "s" before "takeaway"
private val ONE_OF = mapOf("curries" to "curry", "fries" to "fries", "groceries" to "grocery", "chips" to "chips", "wings" to "wings", "sandwiches" to "sandwich")
private val AMPERSAND = Regex("""\s*&\s*""")
private val INITIALS = Regex("[A-Z]{2,}")
private val PLURAL = Regex("([^aius])s$")
private val VOWEL_SOUND = Regex("^(?!eu)[aeiou]", RegexOption.IGNORE_CASE)

/** A cuisine as it is said before "takeaway": "Burgers" → "burger", "Fish & Chips" → "fish and chips", "Indian" stays. */
private fun asKind(cuisine: String): String {
    val said = cuisine.trim().replace(AMPERSAND, " and ").split(SPACES)
        // "BBQ" is initials
        .map { if (it.lowercase() in PROPER || INITIALS.matches(it)) it else it.lowercase() }
    val last = said.last()
    return (said.dropLast(1) + (ONE_OF[last] ?: last.replace(PLURAL, "$1"))).joinToString(" ")
}

private fun listOfWords(items: List<String>) =
    listOf(items.dropLast(1).joinToString(", "), items.lastOrNull().orEmpty()).filter { it.isNotEmpty() }.joinToString(" and ")

/**
 * The intro of a takeaway that hasn't written its own: "Me 2 You Pizza is a pizza, burger and kebab takeaway in Rednal,
 * Birmingham, offering delivery and collection." Delivery and collection count unless the listing says no.
 */
fun aboutTakeaway(name: String, cuisines: List<String>, place: ListedAddress, delivery: Boolean?, collection: Boolean?): String {
    val kind = listOf(listOfWords(cuisines.filter { it.isNotBlank() }.map(::asKind)), "takeaway").filter { it.isNotEmpty() }.joinToString(" ")
    val where = addressParts(place).let { listOfNotNull(it.area, it.city) }.joinToString(", ")
    val ways = listOfNotNull("delivery".takeIf { delivery != false }, "collection".takeIf { collection != false })
    return buildString {
        append(name.trim()).append(" is ").append(if (VOWEL_SOUND.containsMatchIn(kind)) "an " else "a ").append(kind)
        if (where.isNotEmpty()) append(" in ").append(where)
        if (ways.isNotEmpty()) append(", offering ").append(listOfWords(ways))
        append('.')
    }
}
