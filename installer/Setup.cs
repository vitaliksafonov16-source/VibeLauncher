using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using WinForms = System.Windows.Forms;
using IOPath = System.IO.Path;
using WPath = System.Windows.Shapes.Path;

[assembly: AssemblyTitle("VibeLauncher Setup")]
[assembly: AssemblyProduct("VibeLauncher")]
[assembly: AssemblyDescription("VibeLauncher 5.5.1 Express Setup")]
[assembly: AssemblyCompany("VibeLauncher")]
[assembly: AssemblyFileVersion("5.5.1.0")]
[assembly: AssemblyVersion("5.5.1.0")]

namespace VibeLauncherSetup
{
    public sealed class SetupWindow : Window
    {
        private static readonly Brush Bg = B("#0B0716");
        private static readonly Brush Accent = B("#A855F7");
        private static readonly Brush Accent2 = B("#D8B4FE");
        private static readonly Brush Text = B("#F3EEFF");
        private static readonly Brush Muted = B("#C3B8DC");
        private static readonly Brush Dim = B("#857AA0");
        private static readonly Brush Panel = B("#2A2140");
        private static readonly Brush PanelDark = B("#07040E");
        private static readonly Brush Stone = B("#3A2F52");
        private static readonly Brush Line = B("#5B4B7A");
        private static readonly Brush Red = B("#EC3D35");
        private static readonly Brush RedLight = B("#FFAAA0");
        private static readonly Brush HeartEmpty = B("#4A4159");
        private static readonly Brush HeartEmptyLight = B("#6F6288");

        private readonly string defaultDir = IOPath.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VibeLauncher");
        private string installDir;
        private TextBox pathBox;
        private TextBlock percent;
        private TextBlock stats;
        private TextBlock speed;
        private TextBlock eta;
        private TextBlock elapsed;
        private TextBlock fileLabel;
        private TextBlock status;
        private TextBlock step1;
        private TextBlock step2;
        private TextBlock step3;
        private Border step1Badge;
        private Border step2Badge;
        private Border step3Badge;
        private ProgressBar bar;
        private Rectangle progressFill;
        private Border progressTrack;
        private readonly List<WPath> hearts = new List<WPath>();
        private Button installButton;
        private Button chooseButton;
        private Button pauseButton;
        private Button cancelButton;
        private CheckBox vivoCheck;
        private const string VivoModelFileName = "qwen2.5-1.5b-instruct-q4_k_m.gguf";
        private const long VivoModelSize = 1117320736L;
        private static readonly string[] VivoModelUrls = new[]
        {
            "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
            "https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf"
        };
        private bool installed;
        private bool running;
        private bool silent;
        private bool updateMode;
        private Button resetButton;
        private Button deleteButton;
        private bool hasExisting;
        private volatile bool paused;
        private volatile bool canceled;
        private Stopwatch overall;
        private long totalBytes;

        public SetupWindow()
        {
            installDir = defaultDir;
            Title = "VibeLauncher Setup — 5.5.1 Express";
            Width = 1280;
            Height = 800;
            MinWidth = 1280;
            MinHeight = 800;
            MaxWidth = 1280;
            MaxHeight = 800;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            Background = Bg;
            FontFamily = new FontFamily("Segoe UI");
            Content = BuildUi();
            var existing = DetectExisting();
            hasExisting = existing != null;
            if (existing != null)
            {
                updateMode = true;
                installDir = existing;
                pathBox.Text = existing;
                status.Text = "Найдена установка. Обновление сохранит data.";
                installButton.Content = T("Обновить", 18, Text, FontWeights.Bold, "Minecraft Default");
                installButton.Width = 220;
                deleteButton.Visibility = Visibility.Visible;
            }
            else
            {
                status.Text = "Установка не найдена. Будет чистая установка.";
                installButton.Content = T("Установить", 18, Text, FontWeights.Bold, "Minecraft Default");
                installButton.Width = 260;
                deleteButton.Visibility = Visibility.Collapsed;
            }
            resetButton.Visibility = Visibility.Collapsed;
        }

        private static void AddExisting(List<string> candidates, string dir)
        {
            try
            {
                if (!string.IsNullOrWhiteSpace(dir) && File.Exists(IOPath.Combine(dir, "VibeLauncher.exe")))
                    candidates.Add(dir);
            }
            catch {}
        }

        private static string DetectExisting()
        {
            var candidates = new List<string>();
            AddExisting(candidates, IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VibeLauncher"));
            AddExisting(candidates, IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "VibeLauncher"));
            AddExisting(candidates, IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "VibeLauncher"));
            AddExisting(candidates, IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "VibeLauncher"));
            AddExisting(candidates, IOPath.Combine(AppDomain.CurrentDomain.BaseDirectory, "VibeLauncher"));
            AddExisting(candidates, AppDomain.CurrentDomain.BaseDirectory);

            foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
            {
                foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
                {
                    try
                    {
                        var hive = root == Registry.LocalMachine ? RegistryHive.LocalMachine : RegistryHive.CurrentUser;
                        using (var baseKey = RegistryKey.OpenBaseKey(hive, view))
                        using (var uninstall = baseKey.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall"))
                        {
                            if (uninstall != null)
                                foreach (var name in uninstall.GetSubKeyNames())
                                {
                                    using (var key = uninstall.OpenSubKey(name))
                                    {
                                        var display = key == null ? null : key.GetValue("DisplayName") as string;
                                        if (display == null || !display.Contains("VibeLauncher")) continue;
                                        AddExisting(candidates, key.GetValue("InstallLocation") as string);
                                        var icon = key.GetValue("DisplayIcon") as string;
                                        if (!string.IsNullOrEmpty(icon)) AddExisting(candidates, IOPath.GetDirectoryName(icon.Trim('"', ' ')));
                                    }
                                }
                        }
                    }
                    catch {}
                }
            }

            foreach (var shortcut in new[]
            {
                IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "VibeLauncher.lnk"),
                IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "VibeLauncher", "VibeLauncher.lnk"),
            })
            {
                try
                {
                    if (!File.Exists(shortcut)) continue;
                    var shellType = Type.GetTypeFromProgID("WScript.Shell");
                    if (shellType == null) continue;
                    var shell = Activator.CreateInstance(shellType);
                    var link = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { shortcut });
                    var target = link.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, link, null) as string;
                    if (!string.IsNullOrEmpty(target)) AddExisting(candidates, IOPath.GetDirectoryName(target));
                }
                catch {}
            }
            return candidates.FirstOrDefault();
        }

        private static Brush B(string hex) { return (Brush)new BrushConverter().ConvertFromString(hex); }
        private static Color C(string hex) { return (Color)ColorConverter.ConvertFromString(hex); }
        private static FontFamily Pixel { get { return new FontFamily("Minecraft Default"); } }
        private static FontFamily Mono { get { return new FontFamily("Consolas"); } }

        private static TextBlock T(string text, double size, Brush color, FontWeight? weight = null, string family = "Segoe UI")
        {
            return new TextBlock
            {
                Text = text,
                FontSize = size,
                Foreground = color,
                FontWeight = weight ?? FontWeights.Normal,
                FontFamily = new FontFamily(family),
                TextWrapping = TextWrapping.NoWrap
            };
        }

        private static Image Img(string resource, double width, double height)
        {
            var image = new Image { Width = width, Height = height, Stretch = Stretch.Uniform };
            try
            {
                var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource);
                if (stream != null)
                {
                    var bitmap = new BitmapImage();
                    bitmap.BeginInit();
                    bitmap.CacheOption = BitmapCacheOption.OnLoad;
                    bitmap.StreamSource = stream;
                    bitmap.EndInit();
                    bitmap.Freeze();
                    image.Source = bitmap;
                }
            }
            catch { }
            return image;
        }

        private FrameworkElement BuildUi()
        {
            var root = new Grid { Background = Bg };
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(40) });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(728) });
            root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(32) });

            var chrome = BuildTitlebar();
            Grid.SetRow(chrome, 0);
            root.Children.Add(chrome);

            var content = new Grid { ClipToBounds = true };
            var background = new Image
            {
                Source = LoadBitmap("landscape.png"),
                Stretch = Stretch.UniformToFill,
                Width = 1280,
                Height = 728,
                HorizontalAlignment = HorizontalAlignment.Left,
                VerticalAlignment = VerticalAlignment.Top
            };
            content.Children.Add(background);
            var shade = new Rectangle { Width = 1280, Height = 728, Fill = B("#0B0716"), Opacity = 0.68 };
            content.Children.Add(shade);
            var canvas = new Canvas { Width = 1280, Height = 728 };
            content.Children.Add(canvas);
            BuildLeft(canvas);
            BuildRight(canvas);
            Grid.SetRow(content, 1);
            root.Children.Add(content);

            var statusbar = BuildStatusbar();
            Grid.SetRow(statusbar, 2);
            root.Children.Add(statusbar);
            return root;
        }

        private static BitmapImage LoadBitmap(string resource)
        {
            try
            {
                var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource);
                if (stream == null) return null;
                var bitmap = new BitmapImage();
                bitmap.BeginInit();
                bitmap.CacheOption = BitmapCacheOption.OnLoad;
                bitmap.StreamSource = stream;
                bitmap.EndInit();
                bitmap.Freeze();
                return bitmap;
            }
            catch { return null; }
        }

        private FrameworkElement BuildTitlebar()
        {
            var bar = new Border { Height = 40, Background = B("#0B0716"), BorderBrush = B("#A855F7"), BorderThickness = new Thickness(0, 2, 0, 0) };
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var brand = new Canvas { Width = 330, Height = 38 };
            var mark = Img("icon.png", 22, 22); Canvas.SetLeft(mark, 18); Canvas.SetTop(mark, 8); brand.Children.Add(mark);
            var name = T("VibeLauncher", 13, B("#E4D9FF")); Canvas.SetLeft(name, 44); Canvas.SetTop(name, 12); brand.Children.Add(name);
            var edition = T("EXPRESS 5.5.1", 10, B("#857AA0"), null, "Consolas"); Canvas.SetLeft(edition, 171); Canvas.SetTop(edition, 14); brand.Children.Add(edition);
            grid.Children.Add(brand);
            var controls = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            controls.Children.Add(WinButton("—", false, () => WindowState = WindowState.Minimized));
            controls.Children.Add(WinButton("□", false, () => { }));
            controls.Children.Add(WinButton("×", true, Close));
            Grid.SetColumn(controls, 1);
            grid.Children.Add(controls);
            bar.Child = grid;
            bar.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            return bar;
        }

        private Button WinButton(string text, bool close, Action action)
        {
            var b = new Button { Content = text, Width = 42, Height = 34, Background = Brushes.Transparent, BorderThickness = new Thickness(0), Foreground = B("#A79BBF"), FontSize = 18, Cursor = Cursors.Hand, FontFamily = new FontFamily("Segoe UI") };
            b.Click += (s, e) => action();
            b.MouseEnter += (s, e) => b.Background = close ? B("#4a1f1f") : B("#1C1430");
            b.MouseLeave += (s, e) => b.Background = Brushes.Transparent;
            return b;
        }

        private FrameworkElement BuildStatusbar()
        {
            var bar = new Border { Height = 32, Background = B("#0B0716"), BorderBrush = B("#2A2140"), BorderThickness = new Thickness(0, 1, 0, 0) };
            var dot = new Ellipse { Width = 8, Height = 8, Fill = B("#A855F7"), Margin = new Thickness(18, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            var text = T("Все системы в порядке", 11, B("#C4B5FD"));
            text.Margin = new Thickness(11, 0, 0, 0);
            text.VerticalAlignment = VerticalAlignment.Center;
            var version = T("5.5.1 express", 11, B("#C084FC"));
            version.HorizontalAlignment = HorizontalAlignment.Right;
            version.VerticalAlignment = VerticalAlignment.Center;
            version.Margin = new Thickness(0, 0, 18, 0);
            var panel = new DockPanel();
            DockPanel.SetDock(dot, Dock.Left); panel.Children.Add(dot);
            DockPanel.SetDock(text, Dock.Left); panel.Children.Add(text);
            panel.Children.Add(version);
            bar.Child = panel;
            return bar;
        }

        private void BuildLeft(Canvas canvas)
        {
            var eyebrow = T("VIBELAUNCHER / SETUP", 11, Accent2, null, "Consolas");
            Canvas.SetLeft(eyebrow, 56); Canvas.SetTop(eyebrow, 42); canvas.Children.Add(eyebrow);

            var logo = new Border
            {
                Width = 100, Height = 100, Background = B("#221735"), BorderBrush = B("#6D28D9"), BorderThickness = new Thickness(1),
                Child = Img("icon.png", 96, 96)
            };
            Canvas.SetLeft(logo, 56); Canvas.SetTop(logo, 105); canvas.Children.Add(logo);

            var title = T("Твой мир.\nСовсем рядом.", 48, Text, FontWeights.Bold, "Minecraft Default");
            title.LineHeight = 58;
            title.LineStackingStrategy = LineStackingStrategy.BlockLineHeight;
            Canvas.SetLeft(title, 54); Canvas.SetTop(title, 228); canvas.Children.Add(title);

            var sub = T("Уютный лаунчер для больших приключений.", 15, Text);
            Canvas.SetLeft(sub, 56); Canvas.SetTop(sub, 356); canvas.Children.Add(sub);

            var chip = new Border { Width = 250, Height = 36, Background = B("#07040E"), BorderBrush = B("#2A2140"), BorderThickness = new Thickness(1) };
            var inner = new Border { Margin = new Thickness(2), Background = B("#241A3D"), BorderBrush = B("#5B4B7A"), BorderThickness = new Thickness(1, 1, 0, 0), Child = T("5.5.1  express", 12, Accent2, null, "Consolas") };
            ((TextBlock)inner.Child).Margin = new Thickness(14, 0, 0, 0);
            ((TextBlock)inner.Child).VerticalAlignment = VerticalAlignment.Center;
            chip.Child = inner;
            Canvas.SetLeft(chip, 56); Canvas.SetTop(chip, 400); canvas.Children.Add(chip);

            // Optional VivoAsst component: unchecked by default so Setup only
            // downloads the open-source model when the user explicitly opts in.
            vivoCheck = new CheckBox
            {
                Content = "Скачать VivoAsst — локальный ИИ-помощник (Qwen2.5-1.5B, ~1.1 ГБ)",
                Foreground = Text,
                FontFamily = new FontFamily("Segoe UI"),
                FontSize = 12,
                IsChecked = false,
                Cursor = Cursors.Hand,
                ToolTip = "Необязательный open-source ИИ-помощник для сборки модов по описанию или списку. Модель Qwen2.5-1.5B-Instruct (Apache-2.0) и движок llama.cpp (MIT) можно скачать позже в разделе VivoAsst."
            };
            Canvas.SetLeft(vivoCheck, 56); Canvas.SetTop(vivoCheck, 463); canvas.Children.Add(vivoCheck);
            var vivoHint = T("Необязательно: модель и движок можно скачать позже в лаунчере.", 10, Muted, null, "Consolas");
            Canvas.SetLeft(vivoHint, 80); Canvas.SetTop(vivoHint, 489); canvas.Children.Add(vivoHint);

            AddStep(canvas, 56, 517, "01", "Папка установки", true, out step1, out step1Badge);
            AddStep(canvas, 56, 555, "02", "Загрузка файлов", false, out step2, out step2Badge);
            AddStep(canvas, 56, 593, "03", "Готово к приключениям", false, out step3, out step3Badge);

            var foot = T("MINECRAFT JAVA EDITION  /  WINDOWS", 10, Muted, null, "Consolas");
            Canvas.SetLeft(foot, 56); Canvas.SetTop(foot, 670); canvas.Children.Add(foot);
        }

        private void AddStep(Canvas canvas, double x, double y, string number, string label, bool active, out TextBlock labelBlock, out Border badge)
        {
            badge = new Border
            {
                Width = 26, Height = 22, Background = B("#07040E"), BorderThickness = new Thickness(0),
                Child = T(number, 12, active ? Accent2 : B("#C3B8DC"), null, "Consolas")
            };
            ((TextBlock)badge.Child).VerticalAlignment = VerticalAlignment.Center;
            Canvas.SetLeft(badge, x); Canvas.SetTop(badge, y); canvas.Children.Add(badge);
            labelBlock = T(label, 14, active ? Accent2 : (label.StartsWith("02") ? Text : B("#C3B8DC")));
            Canvas.SetLeft(labelBlock, x + 36); Canvas.SetTop(labelBlock, y + 2); canvas.Children.Add(labelBlock);
        }

        private void BuildRight(Canvas canvas)
        {
            var outer = new Border { Width = 680, Height = 608, Background = PanelDark, BorderBrush = B("#2A2140"), BorderThickness = new Thickness(1) };
            Canvas.SetLeft(outer, 544); Canvas.SetTop(outer, 52); canvas.Children.Add(outer);
            var inner = new Border { Margin = new Thickness(2), Background = Panel, BorderBrush = Line, BorderThickness = new Thickness(2, 2, 1, 1) };
            outer.Child = inner;
            var c = new Canvas { Width = 676, Height = 604 };
            inner.Child = c;

            var eyebrow = T("02  /  УСТАНОВКА ЛАУНЧЕРА", 11, Accent2, null, "Consolas");
            Canvas.SetLeft(eyebrow, 32); Canvas.SetTop(eyebrow, 28); c.Children.Add(eyebrow);
            var title = T("Ещё немного — и в игру.", 32, Text, FontWeights.Bold, "Minecraft Default");
            Canvas.SetLeft(title, 32); Canvas.SetTop(title, 61); c.Children.Add(title);
            var sub = T("Скачиваем файлы VibeLauncher на твой компьютер.", 14, Muted);
            Canvas.SetLeft(sub, 32); Canvas.SetTop(sub, 108); c.Children.Add(sub);

            var label = T("ЗАГРУЗКА ФАЙЛОВ", 10, Muted, null, "Consolas");
            Canvas.SetLeft(label, 32); Canvas.SetTop(label, 164); c.Children.Add(label);
            percent = T("0%", 34, Accent2, FontWeights.Bold, "Minecraft Default");
            Canvas.SetLeft(percent, 520); Canvas.SetTop(percent, 150); c.Children.Add(percent);

            for (var i = 0; i < 10; i++)
            {
                var heart = new WPath
                {
                    Data = Geometry.Parse("M 22,38 C 22,38 2,24 2,13 C 2,6 7,2 12,2 C 16,2 20,5 22,8 C 24,5 28,2 32,2 C 37,2 42,6 42,13 C 42,24 22,38 22,38 Z"),
                    Fill = HeartEmpty,
                    Stretch = Stretch.Fill,
                    Width = 40,
                    Height = 36
                };
                Canvas.SetLeft(heart, 32 + i * 54);
                Canvas.SetTop(heart, 206);
                c.Children.Add(heart);
                hearts.Add(heart);
            }

            progressTrack = new Border
            {
                Width = 548, Height = 12, Background = B("#07040E"), BorderBrush = B("#2A2140"),
                BorderThickness = new Thickness(1), Padding = new Thickness(2)
            };
            var trackInner = new Grid { Background = B("#1C1430") };
            progressFill = new Rectangle { Height = 6, Fill = B("#A855F7"), HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Center, Width = 0 };
            trackInner.Children.Add(progressFill);
            progressTrack.Child = trackInner;
            Canvas.SetLeft(progressTrack, 32); Canvas.SetTop(progressTrack, 270); c.Children.Add(progressTrack);

            stats = T("0 МБ из 0 МБ", 12, Muted, null, "Consolas");
            Canvas.SetLeft(stats, 32); Canvas.SetTop(stats, 300); c.Children.Add(stats);
            fileLabel = T("VibeLauncher / подготовка", 12, Muted, null, "Consolas");
            Canvas.SetLeft(fileLabel, 32); Canvas.SetTop(fileLabel, 330); c.Children.Add(fileLabel);

            AddDivider(c, 369);
            AddStat(c, 32, "СКОРОСТЬ", out speed);
            AddStat(c, 257, "ОСТАЛОСЬ", out eta);
            AddStat(c, 482, "ПРОШЛО", out elapsed);
            AddDivider(c, 464);

            var pathLabel = T("Папка установки", 12, Muted);
            Canvas.SetLeft(pathLabel, 32); Canvas.SetTop(pathLabel, 485); c.Children.Add(pathLabel);
            pathBox = new TextBox
            {
                Text = defaultDir, Background = Brushes.Transparent, BorderThickness = new Thickness(0),
                Foreground = Text, FontFamily = Mono, FontSize = 11,
                IsReadOnly = true, Width = 410, Height = 20
            };
            Canvas.SetLeft(pathBox, 32); Canvas.SetTop(pathBox, 509); c.Children.Add(pathBox);
            chooseButton = StoneButton("Изменить", 90, 26, false);
            Canvas.SetLeft(chooseButton, 472); Canvas.SetTop(chooseButton, 507); c.Children.Add(chooseButton);
            chooseButton.Click += (s, e) => ChooseFolder();

            pauseButton = StoneButton("Пауза", 176, 44, false);
            Canvas.SetLeft(pauseButton, 32); Canvas.SetTop(pauseButton, 547); c.Children.Add(pauseButton);
            pauseButton.Click += (s, e) => TogglePause();
            cancelButton = StoneButton("Отмена", 176, 44, false);
            Canvas.SetLeft(cancelButton, 472); Canvas.SetTop(cancelButton, 547); c.Children.Add(cancelButton);
            cancelButton.Click += (s, e) => CancelOrClose();

            installButton = StoneButton("Установить", 260, 44, true);
            Canvas.SetLeft(installButton, 32); Canvas.SetTop(installButton, 547); c.Children.Add(installButton);
            installButton.Click += async (s, e) => await OnInstallClick();
            resetButton = StoneButton("Сброс", 150, 44, false);
            Canvas.SetLeft(resetButton, 304); Canvas.SetTop(resetButton, 547); c.Children.Add(resetButton);
            resetButton.Click += (s, e) => ResetLauncher();
            deleteButton = StoneButton("Удалить", 150, 44, false);
            Canvas.SetLeft(deleteButton, 260); Canvas.SetTop(deleteButton, 547); c.Children.Add(deleteButton);
            deleteButton.Click += (s, e) => DeleteLauncher();
            deleteButton.Visibility = Visibility.Collapsed;
            pauseButton.Visibility = Visibility.Collapsed;
            cancelButton.Visibility = Visibility.Collapsed;

            status = T("Проверим папку и начнём.", 11, Muted);
            Canvas.SetLeft(status, 32); Canvas.SetTop(status, 601); c.Children.Add(status);

            var note = T("Не закрывай установщик — мы всё подготовим сами.", 12, Muted);
            Canvas.SetLeft(note, 583); Canvas.SetTop(note, 683); canvas.Children.Add(note);
        }

        private void AddDivider(Canvas c, double y)
        {
            var line = new Border { Width = 616, Height = 1, Background = B("#4A3B66") };
            Canvas.SetLeft(line, 32); Canvas.SetTop(line, y); c.Children.Add(line);
        }

        private void AddStat(Canvas c, double x, string label, out TextBlock value)
        {
            var l = T(label, 10, Muted, null, "Consolas");
            Canvas.SetLeft(l, x); Canvas.SetTop(l, 391); c.Children.Add(l);
            value = T("—", 24, Text, null, "Minecraft Default");
            Canvas.SetLeft(value, x); Canvas.SetTop(value, 416); c.Children.Add(value);
        }

        private Button StoneButton(string text, double width, double height, bool primary)
        {
            var b = new Button
            {
                Content = T(text, 18, Text, FontWeights.Bold, "Minecraft Default"),
                Width = width,
                Height = height,
                Background = primary ? B("#3B2A5A") : Stone,
                BorderBrush = primary ? Accent2 : Line,
                BorderThickness = new Thickness(2, 2, 1, 2),
                Cursor = Cursors.Hand
            };
            ((TextBlock)b.Content).HorizontalAlignment = HorizontalAlignment.Center;
            ((TextBlock)b.Content).VerticalAlignment = VerticalAlignment.Center;
            ((TextBlock)b.Content).TextAlignment = TextAlignment.Center;
            b.MouseEnter += (s, e) => b.Background = primary ? B("#4C3573") : B("#4A3F63");
            b.MouseLeave += (s, e) => b.Background = primary ? B("#3B2A5A") : Stone;
            return b;
        }

        private void DeleteLauncher()
        {
            if (running) return;
            if (Process.GetProcessesByName("VibeLauncher").Length > 0)
            {
                MessageBox.Show(this, "Закрой VibeLauncher перед удалением.", "VibeLauncher Setup", MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }
            if (!File.Exists(IOPath.Combine(installDir, "VibeLauncher.exe")))
            {
                status.Text = "VibeLauncher.exe не найден. Удалять нечего.";
                return;
            }
            if (MessageBox.Show(this, "Удалить файлы VibeLauncher? Папка data с мирами и аккаунтами останется.", "VibeLauncher Setup", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            try
            {
                foreach (var entry in Directory.GetFileSystemEntries(installDir))
                {
                    if (string.Equals(IOPath.GetFileName(entry), "data", StringComparison.OrdinalIgnoreCase)) continue;
                    try { if (Directory.Exists(entry)) Directory.Delete(entry, true); else File.Delete(entry); } catch {}
                }
                try { File.Delete(IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "VibeLauncher.lnk")); } catch {}
                try { File.Delete(IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "VibeLauncher", "VibeLauncher.lnk")); } catch {}
                hasExisting = false;
                updateMode = false;
                installed = false;
                installButton.Content = T("Установить", 18, Text, FontWeights.Bold, "Minecraft Default");
                installButton.Width = 260;
                installButton.Visibility = Visibility.Visible;
                deleteButton.Visibility = Visibility.Collapsed;
                resetButton.Visibility = Visibility.Collapsed;
                status.Text = "Файлы удалены. data сохранена.";
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "VibeLauncher Setup", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }

        private void ResetLauncher()
        {
            if (running) return;
            var data = IOPath.Combine(installDir, "data");
            if (!Directory.Exists(data))
            {
                status.Text = "Папка data не найдена — сбрасывать нечего.";
                return;
            }
            if (MessageBox.Show(this, "Сбросить настройки и сборки? Текущая data будет переименована в backup, файлы не удаляются.", "VibeLauncher Setup", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            try
            {
                var backup = IOPath.Combine(installDir, "data-backup-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"));
                Directory.Move(data, backup);
                status.Text = "Настройки сброшены. Backup: " + IOPath.GetFileName(backup);
            }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, "VibeLauncher Setup"); }
        }

        private void ChooseFolder()
        {
            using (var dialog = new WinForms.FolderBrowserDialog())
            {
                dialog.Description = "Куда установить VibeLauncher";
                dialog.SelectedPath = installDir;
                dialog.ShowNewFolderButton = true;
                if (dialog.ShowDialog() == WinForms.DialogResult.OK)
                {
                    installDir = dialog.SelectedPath;
                    pathBox.Text = installDir;
                }
            }
        }

        private void TogglePause()
        {
            if (!running) return;
            paused = !paused;
            pauseButton.Content = T(paused ? "Продолжить" : "Пауза", 18, Text, FontWeights.Bold, "Minecraft Default");
            status.Text = paused ? "Установка приостановлена." : "Продолжаем установку…";
        }

        private void CancelOrClose()
        {
            if (running)
            {
                canceled = true;
                paused = false;
                status.Text = "Отменяем установку…";
                cancelButton.IsEnabled = false;
                return;
            }
            Close();
        }

        private void SetStep(int active)
        {
            var badges = new[] { step1Badge, step2Badge, step3Badge };
            var labels = new[] { step1, step2, step3 };
            for (var i = 0; i < badges.Length; i++)
            {
                var current = i == active;
                var done = i < active;
                badges[i].Background = B("#07040E");
                ((TextBlock)badges[i].Child).Foreground = current || done ? Accent2 : Muted;
                labels[i].Foreground = current ? Accent2 : (done ? Text : Muted);
            }
        }

        private void SetHearts(double pct)
        {
            var full = Math.Min(10, (int)Math.Floor(pct / 10.0));
            for (var i = 0; i < hearts.Count; i++)
            {
                hearts[i].Fill = i < full ? Red : HeartEmpty;
            }
        }

        private void RenderProgress(long done, long total, string file, double mbps, TimeSpan elapsedTime)
        {
            var pct = total <= 0 ? 0 : Math.Min(100, done * 100.0 / total);
            percent.Text = ((int)pct) + "%";
            SetHearts(pct);
            if (progressFill != null && progressTrack != null)
            {
                var innerWidth = Math.Max(0, progressTrack.ActualWidth - 8);
                progressFill.Width = innerWidth * pct / 100.0;
            }
            stats.Text = string.Format("{0:0.0} МБ из {1:0.0} МБ", done / 1048576.0, total / 1048576.0);
            fileLabel.Text = "VibeLauncher / " + (string.IsNullOrEmpty(file) ? "resources" : IOPath.GetFileName(file));
            speed.Text = string.Format("{0:0.0} МБ/с", mbps);
            var remain = mbps > 0.1 ? TimeSpan.FromSeconds(Math.Max(0, (total - done) / 1048576.0 / mbps)) : TimeSpan.Zero;
            eta.Text = "~ " + ((int)remain.TotalSeconds) + " сек";
            elapsed.Text = string.Format("{0:00}:{1:00}", (int)elapsedTime.TotalMinutes, elapsedTime.Seconds);
        }

        private static string GetVivoModelPath()
        {
            return IOPath.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "VibeLauncher", "vivoasst", "models", VivoModelFileName);
        }

        private static void DeleteVivoPart()
        {
            try
            {
                var part = GetVivoModelPath() + ".part";
                if (File.Exists(part)) File.Delete(part);
            }
            catch { }
        }

        private async Task OnInstallClick()
        {
            if (installed)
            {
                try { Process.Start(IOPath.Combine(installDir, "VibeLauncher.exe")); }
                catch (Exception ex) { MessageBox.Show(this, ex.Message, "VibeLauncher"); }
                return;
            }
            if (running) return;
            running = true;
            paused = false;
            canceled = false;
            bool wantVivo = vivoCheck != null && vivoCheck.IsChecked == true;
            string vivoWarning = "";
            string vivoNote = "не скачивалась";
            if (vivoCheck != null) vivoCheck.IsEnabled = false;
            installButton.Visibility = Visibility.Collapsed;
            deleteButton.Visibility = Visibility.Collapsed;
            chooseButton.IsEnabled = false;
            pauseButton.Visibility = Visibility.Visible;
            cancelButton.Visibility = Visibility.Visible;
            cancelButton.IsEnabled = true;
            pauseButton.IsEnabled = true;
            SetStep(1);
            status.Text = wantVivo && vivoCheck != null && vivoCheck.IsChecked == true
                ? "Распаковываем VibeLauncher, затем скачаем модель VivoAsst…"
                : "Распаковываем VibeLauncher…";
            overall = Stopwatch.StartNew();
            try
            {
                Directory.CreateDirectory(installDir);
                await Task.Run(() =>
                {
                    var archiveStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip");
                    if (archiveStream == null) throw new Exception("В установщике нет payload.zip.");
                    var stopwatch = Stopwatch.StartNew();
                    long lastUi = 0;
                    long done = 0;
                    long total = 0;
                    long lastSpeedBytes = 0;
                    var lastSpeedTime = TimeSpan.Zero;
                    double mbps = 0;
                    using (var archive = new ZipArchive(archiveStream, ZipArchiveMode.Read))
                    {
                        foreach (var entry in archive.Entries) if (!string.IsNullOrEmpty(entry.Name)) total += entry.Length;
                        if (wantVivo) total += VivoModelSize;
                        totalBytes = total;
                        foreach (var entry in archive.Entries)
                        {
                            if (string.IsNullOrEmpty(entry.Name)) continue;
                            while (paused)
                            {
                                Thread.Sleep(100);
                                if (canceled) throw new OperationCanceledException();
                            }
                            if (canceled) throw new OperationCanceledException();
                            var relative = entry.FullName.Replace('/', IOPath.DirectorySeparatorChar);
                            var target = IOPath.GetFullPath(IOPath.Combine(installDir, relative));
                            var root = IOPath.GetFullPath(installDir) + IOPath.DirectorySeparatorChar;
                            if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                            Directory.CreateDirectory(IOPath.GetDirectoryName(target));
                            using (var input = entry.Open())
                            using (var output = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.Read))
                            {
                                var buffer = new byte[1024 * 128];
                                int read;
                                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                                {
                                    if (canceled) throw new OperationCanceledException();
                                    while (paused) { Thread.Sleep(100); if (canceled) throw new OperationCanceledException(); }
                                    output.Write(buffer, 0, read);
                                    done += read;
                                    if (stopwatch.ElapsedMilliseconds - lastUi > 90)
                                    {
                                        lastUi = stopwatch.ElapsedMilliseconds;
                                        var now = stopwatch.Elapsed;
                                        var dt = (now - lastSpeedTime).TotalSeconds;
                                        if (dt > 0.25)
                                        {
                                            mbps = (done - lastSpeedBytes) / 1048576.0 / dt;
                                            lastSpeedBytes = done;
                                            lastSpeedTime = now;
                                        }
                                        var d = done; var t = total; var file = entry.FullName; var m = mbps; var el = stopwatch.Elapsed;
                                        Dispatcher.BeginInvoke(new Action(() => RenderProgress(d, t, file, m, el)));
                                    }
                                }
                            }
                        }
                    }

                    if (wantVivo)
                    {
                        var modelPath = GetVivoModelPath();
                        var part = modelPath + ".part";
                        bool modelReady = false;
                        bool alreadyThere = false;
                        try { alreadyThere = File.Exists(modelPath) && new FileInfo(modelPath).Length == VivoModelSize; } catch { alreadyThere = false; }
                        if (alreadyThere)
                        {
                            modelReady = true;
                            done += VivoModelSize;
                        }
                        else
                        {
                            Directory.CreateDirectory(IOPath.GetDirectoryName(modelPath));
                            Exception lastError = null;
                            long countedPart = 0;
                            try
                            {
                                if (File.Exists(part) && new FileInfo(part).Length == VivoModelSize)
                                {
                                    if (File.Exists(modelPath)) File.Delete(modelPath);
                                    File.Move(part, modelPath);
                                    modelReady = true;
                                }
                            }
                            catch { modelReady = false; }
                            // A partial model is valuable on a slow connection: try
                            // every mirror twice and continue from the bytes already
                            // on disk with an HTTP Range request.
                            for (int round = 0; round < 2 && !modelReady; round++)
                            {
                                foreach (var url in VivoModelUrls)
                                {
                                    if (canceled) throw new OperationCanceledException();
                                    if (modelReady) break;
                                    try
                                    {
                                        long offset = 0;
                                        try { if (File.Exists(part)) offset = new FileInfo(part).Length; } catch { offset = 0; }
                                        if (offset > VivoModelSize)
                                        {
                                            try { File.Delete(part); } catch { }
                                            offset = 0;
                                        }
                                        if (offset > 0 && countedPart < offset)
                                        {
                                            done += offset - countedPart;
                                            countedPart = offset;
                                        }
                                        var request = (HttpWebRequest)WebRequest.Create(url);
                                        request.UserAgent = "VibeLauncher-Setup/5.5.1";
                                        request.Timeout = 30000;
                                        request.ReadWriteTimeout = 60000;
                                        request.AllowAutoRedirect = true;
                                        request.Accept = "application/octet-stream";
                                        if (offset > 0) request.AddRange(offset);
                                        var proxy = Environment.GetEnvironmentVariable("HTTPS_PROXY");
                                        if (string.IsNullOrEmpty(proxy)) proxy = Environment.GetEnvironmentVariable("https_proxy");
                                        if (string.IsNullOrEmpty(proxy)) proxy = Environment.GetEnvironmentVariable("HTTP_PROXY");
                                        if (string.IsNullOrEmpty(proxy)) proxy = Environment.GetEnvironmentVariable("http_proxy");
                                        if (!string.IsNullOrEmpty(proxy)) request.Proxy = new WebProxy(proxy);
                                        using (var response = request.GetResponse())
                                        using (var input = response.GetResponseStream())
                                        {
                                            var httpResponse = response as HttpWebResponse;
                                            bool append = offset > 0 && httpResponse != null && httpResponse.StatusCode == HttpStatusCode.PartialContent;
                                            if (!append && offset > 0)
                                            {
                                                // The server ignored Range and sent the whole file:
                                                // restart progress from zero.
                                                done -= countedPart;
                                                countedPart = 0;
                                                try { File.Delete(part); } catch { }
                                            }
                                            using (var output = new FileStream(part, append ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.None, 131072))
                                            {
                                                var buffer = new byte[1024 * 128];
                                                int read;
                                                while (input != null && (read = input.Read(buffer, 0, buffer.Length)) > 0)
                                                {
                                                    if (canceled) throw new OperationCanceledException();
                                                    while (paused) { Thread.Sleep(100); if (canceled) throw new OperationCanceledException(); }
                                                    output.Write(buffer, 0, read);
                                                    done += read;
                                                    countedPart += read;
                                                    if (stopwatch.ElapsedMilliseconds - lastUi > 90)
                                                    {
                                                        lastUi = stopwatch.ElapsedMilliseconds;
                                                        var now = stopwatch.Elapsed;
                                                        var dt = (now - lastSpeedTime).TotalSeconds;
                                                        if (dt > 0.25)
                                                        {
                                                            mbps = (done - lastSpeedBytes) / 1048576.0 / dt;
                                                            lastSpeedBytes = done;
                                                            lastSpeedTime = now;
                                                        }
                                                        var d = done; var t = total; var file = "vivoasst/models/" + VivoModelFileName; var m = mbps; var el = stopwatch.Elapsed;
                                                        Dispatcher.BeginInvoke(new Action(() => RenderProgress(d, t, file, m, el)));
                                                    }
                                                }
                                            }
                                        }
                                        var length = new FileInfo(part).Length;
                                        if (length != VivoModelSize)
                                            throw new Exception("Неполный файл модели: " + length + " из " + VivoModelSize + " байт.");
                                        if (File.Exists(modelPath)) File.Delete(modelPath);
                                        File.Move(part, modelPath);
                                        modelReady = true;
                                        lastError = null;
                                        break;
                                    }
                                    catch (OperationCanceledException)
                                    {
                                        throw;
                                    }
                                    catch (Exception ex)
                                    {
                                        lastError = ex;
                                        try
                                        {
                                            if (File.Exists(part) && new FileInfo(part).Length > VivoModelSize) File.Delete(part);
                                        }
                                        catch { }
                                    }
                                }
                            }
                            if (!modelReady)
                            {
                                vivoWarning = "Модель VivoAsst не скачана: " + (lastError != null ? lastError.Message : "неизвестная ошибка") + ". Лаунчер установлен — модель можно скачать позже в разделе VivoAsst.";
                            }
                        }
                        if (modelReady) vivoNote = alreadyThere ? "модель уже установлена" : "модель скачана";
                        else vivoNote = "модель не скачана";
                    }
                });
                RenderProgress(totalBytes, totalBytes, "vivoasst/models/" + VivoModelFileName, 0, overall.Elapsed);
                if (!silent) CreateShortcuts();
                File.WriteAllText(IOPath.Combine(installDir, "VibeLauncher-setup.txt"),
                    "VibeLauncher 5.5.1 Express" + Environment.NewLine +
                    "Установлено: " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + Environment.NewLine +
                    "Папка: " + installDir + Environment.NewLine +
                    "VivoAsst: " + vivoNote + Environment.NewLine +
                    (string.IsNullOrEmpty(vivoWarning) ? "" : vivoWarning + Environment.NewLine));
                installed = true;
                hasExisting = true;
                running = false;
                SetStep(2);
                if (!string.IsNullOrEmpty(vivoWarning))
                {
                    status.Text = "Готово, но модель VivoAsst не скачана — её можно скачать в лаунчере.";
                    if (!silent) MessageBox.Show(this, vivoWarning, "VibeLauncher Setup", MessageBoxButton.OK, MessageBoxImage.Warning);
                }
                else
                {
                    status.Text = updateMode ? "Готово. VibeLauncher обновлён, data сохранена." : "Готово. Ярлык создан на рабочем столе.";
                }
                pauseButton.Visibility = Visibility.Collapsed;
                cancelButton.Visibility = Visibility.Collapsed;
                installButton.Content = T("Запустить VibeLauncher", 18, Text, FontWeights.Bold, "Minecraft Default");
                installButton.Visibility = Visibility.Visible;
                installButton.IsEnabled = true;
                chooseButton.IsEnabled = false;
                eta.Text = "—";
                if (silent) Close();
            }
            catch (OperationCanceledException)
            {
                DeleteVivoPart();
                running = false;
                paused = false;
                if (vivoCheck != null) vivoCheck.IsEnabled = true;
                status.Text = "Установка отменена.";
                chooseButton.IsEnabled = true;
                pauseButton.Visibility = Visibility.Collapsed;
                cancelButton.Visibility = Visibility.Collapsed;
                installButton.Content = T(hasExisting ? "Обновить" : "Установить", 18, Text, FontWeights.Bold, "Minecraft Default");
                installButton.Width = hasExisting ? 220 : 260;
                installButton.Visibility = Visibility.Visible;
                installButton.IsEnabled = true;
                deleteButton.Visibility = hasExisting ? Visibility.Visible : Visibility.Collapsed;
            }
            catch (Exception ex)
            {
                DeleteVivoPart();
                running = false;
                paused = false;
                if (vivoCheck != null) vivoCheck.IsEnabled = true;
                chooseButton.IsEnabled = true;
                pauseButton.Visibility = Visibility.Collapsed;
                cancelButton.Visibility = Visibility.Collapsed;
                installButton.Visibility = Visibility.Visible;
                installButton.IsEnabled = true;
                deleteButton.Visibility = hasExisting ? Visibility.Visible : Visibility.Collapsed;
                status.Text = "Ошибка: " + ex.Message;
                MessageBox.Show(this, ex.Message, "VibeLauncher Setup", MessageBoxButton.OK, MessageBoxImage.Error);
            }
        }

        private void CreateShortcuts()
        {
            try
            {
                var exe = IOPath.Combine(installDir, "VibeLauncher.exe");
                var shellType = Type.GetTypeFromProgID("WScript.Shell");
                if (shellType == null) return;
                var shell = Activator.CreateInstance(shellType);
                var desktop = IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "VibeLauncher.lnk");
                CreateShortcut(shell, desktop, exe, installDir);
                var programs = IOPath.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "VibeLauncher");
                Directory.CreateDirectory(programs);
                CreateShortcut(shell, IOPath.Combine(programs, "VibeLauncher.lnk"), exe, installDir);
            }
            catch { }
        }

        private static void CreateShortcut(object shell, string path, string target, string workingDirectory)
        {
            var shortcut = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
            shortcut.GetType().InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { target });
            shortcut.GetType().InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDirectory });
            shortcut.GetType().InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { target + ",0" });
            shortcut.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
        }

        [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
        private static extern int AddFontResourceEx(string file, uint fl, IntPtr res);

        private static void RegisterFont()
        {
            try
            {
                foreach (var name in new[] { "MinecraftDefault-Regular.ttf", "MinecraftDefault-Bold.ttf" })
                {
                    var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("fonts/" + name);
                    if (stream == null) continue;
                    var file = IOPath.Combine(IOPath.GetTempPath(), "VibeLauncher-" + name);
                    using (var output = File.Create(file)) stream.CopyTo(output);
                    AddFontResourceEx(file, 0, IntPtr.Zero);
                }
            }
            catch { }
        }

        [STAThread]
        public static void Main(string[] args)
        {
            RegisterFont();
            var app = new Application();
            var window = new SetupWindow();
            var silent = args.Any(a => string.Equals(a, "/S", StringComparison.OrdinalIgnoreCase));
            var dirArg = args.FirstOrDefault(a => a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase));
            if (silent)
            {
                window.silent = true;
                if (dirArg != null) window.installDir = dirArg.Substring(3);
                window.Loaded += async (s, e) => await window.OnInstallClick();
            }
            app.Run(window);
        }
    }
}

