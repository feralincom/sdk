using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace Feralin.Unity
{
    /// <summary>
    /// İsteğe bağlı reklam kimliği okuyucusu. Yalnız <see cref="FeralinOptions.CollectAdvertisingId"/> açıkken, reklam ölçümü izni verilmişken
    /// ve çocuk kipi kapalıyken, ilk açılışta bir kez çağrılır. Sonuç ayrı bir iş parçacığında da verilebilir; okunamazsa <c>null</c>.
    /// </summary>
    public interface IAdvertisingIdSource
    {
        /// <summary>Kimliği okur; <paramref name="onResult"/> bir kez çağrılır.</summary>
        void Read(Action<string> onResult);
    }

    // Çocuk kipi, izin süresi, reklam kimliği ve e-posta/telefon özeti (Android çekirdeğiyle aynı kurallar).
    public sealed partial class FeralinClient
    {
        internal const string MarkerAdConsentAt = "ad_consent_at";
        internal const string AdvertisingIdProperty = "advertising_id";
        private const string ConsentAtProperty = "consent_at";
        private static readonly Regex AdvertisingIdPattern = new Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\z", RegexOptions.CultureInvariant);
        private const string ZeroAdvertisingId = "00000000-0000-0000-0000-000000000000";

        private readonly bool _childDirected;
        private readonly int _consentMaxAgeDays;
        private readonly IAdvertisingIdSource _advertisingIdSource;
        // Oyunun verdiği karar; _consent çocuk kipi ve izin süresi uygulanmış, kullanılan değerdir. _gate altında.
        private Consent _rawConsent;
        private bool _adConsentExpired;
        private DateTimeOffset? _adConsentAt;
        // E-posta/telefon özetleri (yalnız SHA-256); bellekte tutulur, diske yalnız reklam izinli olayın içinde girer. _gate altında.
        private Dictionary<string, object> _userDataHashes;

        /// <summary>
        /// Kimliği bildirir ve e-posta/telefonu cihazda özetler; yalnız özet, <c>fr_</c> sistem olayları dışındaki olaylara
        /// <c>fr_user_data</c> olarak eklenir. Yalnız reklam ölçümü izni açıkken (iOS'ta ATT reddedilmemişken) çalışır; izin yoksa, izin
        /// süresi dolduysa ya da <see cref="FeralinOptions.ChildDirected"/> açıksa hiçbir şey üretilmez (izin sonradan verilirse yeniden
        /// çağırın). Özet bellekte tutulur; izin geri çekilince, kullanıcı değişince ve <see cref="Reset"/> ile silinir. <c>null</c> özeti siler.
        /// </summary>
        public void Identify(string userId, UserData userData)
        {
            Identify(userId);
            lock (_gate)
            {
                var same = !string.IsNullOrEmpty(userId) && userId == _userId;
                _userDataHashes = same && userData != null && _consent.Analytics && EffectiveAdvertising(_consent) ? UserDataHash.Hash(userData) : null;
            }
        }

        /// <summary>
        /// Kullanıcı reklam ölçümü iznini yeniden onayladı (izin süresi dolduktan sonra yeniden soruldu): izin zamanı yenilenir ve oyunun son
        /// kararı yeniden uygulanır. <see cref="FeralinOptions.ConsentMaxAgeDays"/> verilmemişse etkisizdir.
        /// </summary>
        public void ConfirmAdvertisingConsent()
        {
            Consent raw;
            lock (_gate)
            {
                if (!_consentDecided)
                {
                    return;
                }
                raw = _rawConsent;
                if (raw.Analytics && ChildSafe(raw).Advertising)
                {
                    StoreAdConsentAtLocked(_now());
                }
            }
            SetConsent(raw);
        }

        // Çocuklara yönelik uygulamada reklam ölçümü ve kişiselleştirme izni her zaman kapalıdır (COPPA).
        private Consent ChildSafe(Consent value) =>
            _childDirected ? new Consent(value.Analytics, false, false, value.SessionReplay) : value;

        // İzin süresi: reklam izninin verildiği an bir kez yazılır (oyun her açılışta aynı izni yeniden verse de sıfırlanmaz). Süre dolmuşsa
        // reklam izni verilmemiş sayılır; ConfirmAdvertisingConsent zamanı yeniler.
        private Consent ResolveConsentLocked(Consent raw)
        {
            _rawConsent = raw;
            var safe = ChildSafe(raw);
            if (!safe.Analytics || !safe.Advertising)
            {
                _adConsentExpired = false;
                _adConsentAt = null;
                if (_store != null)
                {
                    StoreCall(() => _store.RemoveMarker(MarkerAdConsentAt));
                }
                return safe;
            }
            var now = _now();
            if (_adConsentAt == null && _store != null)
            {
                string stored = null;
                StoreCall(() => stored = _store.GetMarker(MarkerAdConsentAt));
                if (long.TryParse(stored, NumberStyles.Integer, CultureInfo.InvariantCulture, out var millis) && millis > 0 && millis < 253402300800000L)
                {
                    _adConsentAt = DateTimeOffset.FromUnixTimeMilliseconds(millis);
                }
            }
            if (_adConsentAt == null)
            {
                StoreAdConsentAtLocked(now);
            }
            _adConsentExpired = _consentMaxAgeDays > 0 && now - _adConsentAt.Value > TimeSpan.FromDays(_consentMaxAgeDays);
            return _adConsentExpired ? new Consent(true, false, safe.Personalization, safe.SessionReplay) : safe;
        }

        private void StoreAdConsentAtLocked(DateTimeOffset at)
        {
            _adConsentAt = at;
            if (_store != null)
            {
                StoreCall(() => _store.PutMarker(MarkerAdConsentAt, at.ToUnixTimeMilliseconds().ToString(CultureInfo.InvariantCulture)));
            }
        }

        // ATT reddi olay kuyruktayken gelmiş olabilir: özet izin olmadan gönderilmez. _gate altında.
        private void DropUserDataIfNotAllowedLocked()
        {
            if (_consent.Analytics && EffectiveAdvertising(_consent))
            {
                return;
            }
            _userDataHashes = null;
            if (_userDataQueued)
            {
                _userDataQueued = false;
                StripQueuedAttributionLocked(_consent);
            }
        }

        private bool _userDataQueued;

        // İsteğe bağlı reklam kimliği; kaynak yoksa ya da koşul sağlanmıyorsa beklemeden null.
        private void ReadAdvertisingId(bool advertising, Action<string> onResult)
        {
            if (!advertising || _childDirected || _advertisingIdSource == null)
            {
                onResult(null);
                return;
            }
            var settled = 0;
            Action<string> once = value =>
            {
                if (System.Threading.Interlocked.Exchange(ref settled, 1) == 0)
                {
                    onResult(NormalizeAdvertisingId(value));
                }
            };
            try
            {
                _advertisingIdSource.Read(once);
            }
            catch (Exception ex)
            {
                WriteDebug("reklam kimliği okunamadı: " + ex.GetType().Name);
                once(null);
            }
        }

        /// <summary>UUID olmayan ve sıfırlanmış (izleme kapalı) değer <c>null</c>; aksi hâlde küçük harfli kimlik.</summary>
        internal static string NormalizeAdvertisingId(string value)
        {
            var id = value?.Trim().ToLowerInvariant();
            return id != null && id != ZeroAdvertisingId && AdvertisingIdPattern.IsMatch(id) ? id : null;
        }
    }
}
